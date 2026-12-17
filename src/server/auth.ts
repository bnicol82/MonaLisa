/**
 * Logins. A browser session is a random token in an httpOnly cookie. It can be signed in to a
 * Mona Lisa account (username + PIN), which brings every team the account owns, and also to
 * single teams by their team PIN (one per league), the older way in that still works for
 * teams no account owns. PINs are hashed with scrypt.
 */
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { nowIso, one, type DB } from './db.js';

export const SESSION_COOKIE = 'ml_session';
const ONE_YEAR_MS = 365 * 86_400_000;

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pin, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPin(pin: string, stored: string | null): boolean {
  if (!stored) return false;
  const [scheme, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = crypto.scryptSync(pin, Buffer.from(saltB64, 'base64url'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function getSessionToken(req: Request): string | null {
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  return typeof token === 'string' && token.length > 10 ? token : null;
}

function newToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function setSessionCookie(res: Response, token: string, secureCookie: boolean): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie,
    maxAge: ONE_YEAR_MS,
    path: '/',
  });
}

/** Link `teamId` to this browser's session, creating the session if needed. */
export async function signInTeam(db: DB, req: Request, res: Response, teamId: number, secureCookie: boolean): Promise<void> {
  let token = getSessionToken(req);
  const exists = token ? await one(db, 'SELECT 1 FROM sessions WHERE token = $1', [token]) : undefined;
  if (!token || !exists) {
    token = newToken();
    await db.query('INSERT INTO sessions (token, created_at) VALUES ($1, $2)', [token, nowIso()]);
  }
  const t = token;
  await db.tx(async (q) => {
    // One team per league per session: replace any other team from the same league.
    await q.query(
      `DELETE FROM session_teams WHERE token = $1 AND team_id IN (
         SELECT id FROM teams WHERE league_id = (SELECT league_id FROM teams WHERE id = $2))`,
      [t, teamId],
    );
    await q.query('INSERT INTO session_teams (token, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [t, teamId]);
  });
  setSessionCookie(res, token, secureCookie);
}

/**
 * Sign this browser in to an account. The session gets a fresh token (so a token issued before
 * sign-in can't ride along), and keeps the teams it was already signed in to by team PIN.
 */
export async function signInAccount(db: DB, req: Request, res: Response, accountId: string, secureCookie: boolean): Promise<void> {
  const old = getSessionToken(req);
  const token = newToken();
  await db.tx(async (q) => {
    await q.query('INSERT INTO sessions (token, created_at, account_id) VALUES ($1, $2, $3)', [token, nowIso(), accountId]);
    if (old) {
      await q.query(
        `INSERT INTO session_teams (token, team_id) SELECT $1, team_id FROM session_teams WHERE token = $2 ON CONFLICT DO NOTHING`,
        [token, old],
      );
      await q.query('DELETE FROM sessions WHERE token = $1', [old]);
    }
  });
  setSessionCookie(res, token, secureCookie);
}

/** Sign this browser out of everything: its account and every team. */
export async function signOutEverywhereHere(db: DB, req: Request, res: Response, secureCookie: boolean): Promise<void> {
  const token = getSessionToken(req);
  if (token) await db.query('DELETE FROM sessions WHERE token = $1', [token]);
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: secureCookie, path: '/' });
}

/** The account this browser is signed in to, if any. */
export async function sessionAccountId(db: DB, req: Request): Promise<string | null> {
  const token = getSessionToken(req);
  if (!token) return null;
  const row = await one<{ account_id: string | null }>(db, 'SELECT account_id FROM sessions WHERE token = $1', [token]);
  return row?.account_id ?? null;
}

/** Teams this browser is signed in to by team PIN (not through an account). */
export async function sessionPinTeamIds(db: DB, req: Request): Promise<number[]> {
  const token = getSessionToken(req);
  if (!token) return [];
  const rows = await db.query<{ team_id: number }>('SELECT team_id FROM session_teams WHERE token = $1', [token]);
  return rows.map((r) => r.team_id);
}

export async function signOutLeague(db: DB, req: Request, leagueId: string): Promise<void> {
  const token = getSessionToken(req);
  if (!token) return;
  await db.query(
    'DELETE FROM session_teams WHERE token = $1 AND team_id IN (SELECT id FROM teams WHERE league_id = $2)',
    [token, leagueId],
  );
}

/**
 * The team this browser is signed in as in `leagueId`, if any: the account's team there, else a
 * team signed in to by PIN.
 */
export async function sessionTeamId(db: DB, req: Request, leagueId: string): Promise<number | null> {
  const token = getSessionToken(req);
  if (!token) return null;
  const row = await one<{ id: number }>(
    db,
    `WITH s AS (SELECT account_id FROM sessions WHERE token = $1)
     SELECT t.id FROM teams t
     WHERE t.league_id = $2
       AND (t.account_id = (SELECT account_id FROM s)
            OR t.id IN (SELECT team_id FROM session_teams WHERE token = $1))
     ORDER BY CASE WHEN t.account_id = (SELECT account_id FROM s) THEN 0 ELSE 1 END, t.id
     LIMIT 1`,
    [token, leagueId],
  );
  return row?.id ?? null;
}

export async function sessionLeagueIds(db: DB, req: Request): Promise<string[]> {
  const token = getSessionToken(req);
  if (!token) return [];
  const rows = await db.query<{ league_id: string }>(
    `SELECT DISTINCT t.league_id FROM teams t
     WHERE t.account_id = (SELECT account_id FROM sessions WHERE token = $1)
        OR t.id IN (SELECT team_id FROM session_teams WHERE token = $1)`,
    [token],
  );
  return rows.map((r) => r.league_id);
}

export interface ThrottleLimit {
  max: number;
  windowMs: number;
}

/** 8 misses in 15 minutes, and 30 in a day, so a short PIN can't be walked through slowly. */
export const PIN_LIMITS: ThrottleLimit[] = [
  { max: 8, windowMs: 15 * 60_000 },
  { max: 30, windowMs: 24 * 3_600_000 },
];

/**
 * Brute-force guard for PIN logins (and a rate limit for texted codes), kept in the database so
 * it holds across serverless instances.
 */
export class LoginThrottle {
  private readonly longestMs: number;

  constructor(
    private readonly db: DB,
    private readonly limits: ThrottleLimit[] = PIN_LIMITS,
  ) {
    this.longestMs = Math.max(...limits.map((l) => l.windowMs));
  }

  async blocked(key: string): Promise<boolean> {
    const now = Date.now();
    const rows = await this.db.query<{ at: number }>('SELECT at FROM login_failures WHERE key = $1 AND at > $2', [
      key,
      now - this.longestMs,
    ]);
    return this.limits.some((l) => rows.filter((r) => r.at > now - l.windowMs).length >= l.max);
  }

  async fail(key: string): Promise<void> {
    await this.db.query('INSERT INTO login_failures (key, at) VALUES ($1, $2)', [key, Date.now()]);
    // Housekeeping: forget old entries (no limit looks back more than a day).
    await this.db.query('DELETE FROM login_failures WHERE at < $1', [Date.now() - Math.max(this.longestMs, 24 * 3_600_000)]);
  }

  async reset(key: string): Promise<void> {
    await this.db.query('DELETE FROM login_failures WHERE key = $1', [key]);
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(length: number): string {
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function randomId(): string {
  return crypto.randomBytes(9).toString('base64url');
}
