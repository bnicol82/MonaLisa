/**
 * Lightweight team logins: each team has a PIN (hashed with scrypt). A browser
 * session is a random token in an httpOnly cookie, linked to every team it has
 * signed in as (one per league).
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

/** Link `teamId` to this browser's session, creating the session if needed. */
export async function signInTeam(db: DB, req: Request, res: Response, teamId: number, secureCookie: boolean): Promise<void> {
  let token = getSessionToken(req);
  const exists = token ? await one(db, 'SELECT 1 FROM sessions WHERE token = $1', [token]) : undefined;
  if (!token || !exists) {
    token = crypto.randomBytes(24).toString('base64url');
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
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie,
    maxAge: ONE_YEAR_MS,
    path: '/',
  });
}

export async function signOutLeague(db: DB, req: Request, leagueId: string): Promise<void> {
  const token = getSessionToken(req);
  if (!token) return;
  await db.query(
    'DELETE FROM session_teams WHERE token = $1 AND team_id IN (SELECT id FROM teams WHERE league_id = $2)',
    [token, leagueId],
  );
}

/** The team this browser is signed in as in `leagueId`, if any. */
export async function sessionTeamId(db: DB, req: Request, leagueId: string): Promise<number | null> {
  const token = getSessionToken(req);
  if (!token) return null;
  const row = await one<{ id: number }>(
    db,
    `SELECT t.id FROM session_teams st JOIN teams t ON t.id = st.team_id
     WHERE st.token = $1 AND t.league_id = $2`,
    [token, leagueId],
  );
  return row?.id ?? null;
}

export async function sessionLeagueIds(db: DB, req: Request): Promise<string[]> {
  const token = getSessionToken(req);
  if (!token) return [];
  const rows = await db.query<{ league_id: string }>(
    `SELECT DISTINCT t.league_id FROM session_teams st JOIN teams t ON t.id = st.team_id WHERE st.token = $1`,
    [token],
  );
  return rows.map((r) => r.league_id);
}

/**
 * Brute-force guard for PIN logins, kept in the database so it holds across
 * serverless instances.
 */
export class LoginThrottle {
  constructor(
    private readonly db: DB,
    private readonly maxFailures = 8,
    private readonly windowMs = 15 * 60_000,
  ) {}

  async blocked(key: string): Promise<boolean> {
    const cutoff = Date.now() - this.windowMs;
    const row = await one<{ n: number }>(this.db, 'SELECT COUNT(*)::int AS n FROM login_failures WHERE key = $1 AND at > $2', [
      key,
      cutoff,
    ]);
    return (row?.n ?? 0) >= this.maxFailures;
  }

  async fail(key: string): Promise<void> {
    await this.db.query('INSERT INTO login_failures (key, at) VALUES ($1, $2)', [key, Date.now()]);
    // Housekeeping: forget old failures.
    await this.db.query('DELETE FROM login_failures WHERE at < $1', [Date.now() - this.windowMs]);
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
