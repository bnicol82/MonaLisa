/**
 * Texted codes for PIN resets and phone checks, through Twilio Verify. Twilio makes, sends and
 * checks the codes; nothing secret is stored here. It switches on when the three TWILIO_*
 * variables are set (in Vercel: Project → Settings → Environment Variables), and stays off
 * otherwise, in which case the app explains other ways back in.
 */
import { HttpError } from './errors.js';

export interface SmsVerifier {
  /** Text a fresh code to `to` (E.164). */
  send(to: string): Promise<void>;
  /** Is `code` the code most recently texted to `to`? */
  check(to: string, code: string): Promise<boolean>;
}

const VERIFY_BASE = 'https://verify.twilio.com/v2';

export function twilioVerifyFromEnv(env: NodeJS.ProcessEnv = process.env): SmsVerifier | null {
  const sid = env.TWILIO_ACCOUNT_SID?.trim();
  const token = env.TWILIO_AUTH_TOKEN?.trim();
  const service = env.TWILIO_VERIFY_SERVICE_SID?.trim();
  if (!sid || !token || !service) return null;
  return new TwilioVerify(sid, token, service);
}

class TwilioVerify implements SmsVerifier {
  private readonly auth: string;

  constructor(
    accountSid: string,
    authToken: string,
    private readonly serviceSid: string,
  ) {
    this.auth = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`;
  }

  private async post(path: string, form: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
    let res: Response;
    try {
      res = await fetch(`${VERIFY_BASE}/Services/${encodeURIComponent(this.serviceSid)}/${path}`, {
        method: 'POST',
        headers: { authorization: this.auth, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new HttpError(503, 'Couldn’t reach the texting service. Try again in a minute.');
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body };
  }

  async send(to: string): Promise<void> {
    const { status, body } = await this.post('Verifications', { To: to, Channel: 'sms' });
    if (status >= 200 && status < 300) return;
    const code = Number(body.code);
    if (status === 429 || code === 60203) throw new HttpError(429, 'Too many codes sent to that phone. Try again later.');
    if (code === 60200 || code === 21211 || code === 60205 || code === 21614) {
      throw new HttpError(400, 'That number can’t get text messages.');
    }
    console.warn('Twilio Verify send failed', status, code);
    throw new HttpError(503, 'The code couldn’t be sent. Try again in a minute.');
  }

  async check(to: string, code: string): Promise<boolean> {
    const { status, body } = await this.post('VerificationCheck', { To: to, Code: code });
    // 404: no pending code (expired, already used, or too many wrong tries).
    if (status === 404) return false;
    if (status === 429 || Number(body.code) === 60202) throw new HttpError(429, 'Too many wrong codes. Ask for a new one.');
    if (status >= 200 && status < 300) return body.status === 'approved';
    console.warn('Twilio Verify check failed', status, body.code);
    throw new HttpError(503, 'The code couldn’t be checked. Try again in a minute.');
  }
}
