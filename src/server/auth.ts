/**
 * Lightweight team logins: each team has a PIN (hashed with scrypt). A browser
 * session is a random token in an httpOnly cookie, linked to every team it has
 * signed in as (one per league).
 */
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { DB } from './db';
import { nowIso } from './db';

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
export function signInTeam(db: DB, req: Request, res: Response, teamId: number, secureCookie: boolean): void {
  let token = getSessionToken(req);
  const exists = token && db.prepare('SELECT 1 FROM sessions WHERE token = ?').get(token);
  if (!token || !exists) {
    token = crypto.randomBytes(24).toString('base64url');
    db.prepare('INSERT INTO sessions (token, created_at) VALUES (?, ?)').run(token, nowIso());
  }
  // One team per league per session: replace any other team from the same league.
  db.prepare(
    `DELETE FROM session_teams WHERE token = ? AND team_id IN (
       SELECT id FROM teams WHERE league_id = (SELECT league_id FROM teams WHERE id = ?))`,
  ).run(token, teamId);
  db.prepare('INSERT OR IGNORE INTO session_teams (token, team_id) VALUES (?, ?)').run(token, teamId);
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie,
    maxAge: ONE_YEAR_MS,
    path: '/',
  });
}

export function signOutLeague(db: DB, req: Request, leagueId: string): void {
  const token = getSessionToken(req);
  if (!token) return;
  db.prepare(
    'DELETE FROM session_teams WHERE token = ? AND team_id IN (SELECT id FROM teams WHERE league_id = ?)',
  ).run(token, leagueId);
}

/** The team this browser is signed in as in `leagueId`, if any. */
export function sessionTeamId(db: DB, req: Request, leagueId: string): number | null {
  const token = getSessionToken(req);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT t.id FROM session_teams st JOIN teams t ON t.id = st.team_id
       WHERE st.token = ? AND t.league_id = ?`,
    )
    .get(token, leagueId) as { id: number } | undefined;
  return row?.id ?? null;
}

export function sessionLeagueIds(db: DB, req: Request): string[] {
  const token = getSessionToken(req);
  if (!token) return [];
  const rows = db
    .prepare(
      `SELECT DISTINCT t.league_id FROM session_teams st JOIN teams t ON t.id = st.team_id WHERE st.token = ?`,
    )
    .all(token) as { league_id: string }[];
  return rows.map((r) => r.league_id);
}

/** Simple in-memory brute-force guard for PIN logins. */
export class LoginThrottle {
  private failures = new Map<string, number[]>();
  constructor(
    private readonly maxFailures = 8,
    private readonly windowMs = 15 * 60_000,
  ) {}

  private recent(key: string): number[] {
    const cutoff = Date.now() - this.windowMs;
    const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    this.failures.set(key, list);
    return list;
  }

  blocked(key: string): boolean {
    return this.recent(key).length >= this.maxFailures;
  }

  fail(key: string): void {
    this.recent(key).push(Date.now());
  }

  reset(key: string): void {
    this.failures.delete(key);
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
