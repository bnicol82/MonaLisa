/**
 * Sending web push notifications (phone alerts). The VAPID signing keys are made once and
 * kept in the database (app_settings), so there's nothing to configure; VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY override them if set.
 */
import webpush from 'web-push';
import { one, type DB } from './db.js';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** 'gone' = the device turned alerts off or uninstalled the app: forget the subscription. */
export type PushResult = 'ok' | 'gone' | 'error';

export interface PushSender {
  publicKey(): Promise<string>;
  send(target: PushTarget, payload: string): Promise<PushResult>;
}

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

async function vapidKeys(db: DB, env: NodeJS.ProcessEnv): Promise<VapidKeys> {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  const fresh = webpush.generateVAPIDKeys();
  // The first instance to get here wins; everyone then reads the same keys.
  await db.query(`INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(fresh)]);
  const row = await one<{ value: string }>(db, `SELECT value FROM app_settings WHERE key = 'vapid'`);
  return JSON.parse(row!.value) as VapidKeys;
}

/** Who the push services can contact about these alerts: the app's own address. */
function subject(env: NodeJS.ProcessEnv): string {
  if (env.PUSH_SUBJECT) return env.PUSH_SUBJECT;
  const host = env.VERCEL_PROJECT_PRODUCTION_URL ?? env.VERCEL_URL;
  return host ? `https://${host}` : 'https://localhost';
}

export function webPushSender(db: DB, env: NodeJS.ProcessEnv = process.env): PushSender {
  let keys: Promise<VapidKeys> | null = null;
  const load = () =>
    (keys ??= vapidKeys(db, env).catch((err) => {
      keys = null;
      throw err;
    }));
  return {
    async publicKey() {
      return (await load()).publicKey;
    },
    async send(target, payload) {
      const k = await load();
      try {
        await webpush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
          vapidDetails: { subject: subject(env), publicKey: k.publicKey, privateKey: k.privateKey },
          TTL: 6 * 3600,
          urgency: 'high',
          timeout: 5000,
        });
        return 'ok';
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) return 'gone';
        console.warn('Push failed:', status ?? (err as Error).message);
        return 'error';
      }
    },
  };
}
