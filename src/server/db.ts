/**
 * Postgres access. In production (Vercel) this is Neon via DATABASE_URL; locally and in
 * tests it falls back to PGlite, an embedded Postgres, so no database server is needed.
 */
import { createHash } from 'node:crypto';
import pg from 'pg';

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface DB extends Queryable {
  /** Run `fn` in a transaction; it commits when `fn` resolves and rolls back if it throws. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS leagues (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  season            INTEGER NOT NULL,
  start_week        INTEGER NOT NULL,
  max_teams         INTEGER NOT NULL,
  bench_slots       INTEGER NOT NULL,
  bench_auto        SMALLINT NOT NULL DEFAULT 1,
  scoring_json      TEXT NOT NULL,
  scoring_source    TEXT NOT NULL,
  sleeper_league_id TEXT,
  invite_code       TEXT NOT NULL UNIQUE,
  allow_free_agency SMALLINT NOT NULL DEFAULT 1,
  draft_status      TEXT NOT NULL DEFAULT 'pre',
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id              SERIAL PRIMARY KEY,
  league_id       TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  manager_name    TEXT NOT NULL,
  sleeper_user_id TEXT,
  avatar          TEXT,
  pin_hash        TEXT,
  is_commissioner SMALLINT NOT NULL DEFAULT 0,
  draft_slot      INTEGER,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS teams_league ON teams(league_id);

CREATE TABLE IF NOT EXISTS roster_players (
  league_id    TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  team_id      INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id    TEXT NOT NULL,
  acquired_via TEXT NOT NULL,
  acquired_at  TEXT NOT NULL,
  seq          SERIAL,
  PRIMARY KEY (league_id, player_id)
);
CREATE INDEX IF NOT EXISTS roster_team ON roster_players(team_id);

CREATE TABLE IF NOT EXISTS lineups (
  team_id    INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  week       INTEGER NOT NULL,
  slots_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (team_id, week)
);

CREATE TABLE IF NOT EXISTS week_locks (
  league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  week      INTEGER NOT NULL,
  lock_at   TEXT,
  PRIMARY KEY (league_id, week)
);

CREATE TABLE IF NOT EXISTS draft_picks (
  league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  pick_no   INTEGER NOT NULL,
  team_id   INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  made_at   TEXT NOT NULL,
  PRIMARY KEY (league_id, pick_no)
);

CREATE TABLE IF NOT EXISTS transactions (
  id             SERIAL PRIMARY KEY,
  league_id      TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  team_id        INTEGER NOT NULL,
  type           TEXT NOT NULL,
  add_player_id  TEXT,
  drop_player_id TEXT,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session_teams (
  token   TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  PRIMARY KEY (token, team_id)
);

CREATE TABLE IF NOT EXISTS login_failures (
  key TEXT NOT NULL,
  at  DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS login_failures_key ON login_failures(key, at);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         SERIAL PRIMARY KEY,
  league_id  TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  team_id    INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_league ON chat_messages(league_id, id);
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS awards_json TEXT;

-- The week whose awards have been posted to chat (once per league and week).
CREATE TABLE IF NOT EXISTS weekly_awards (
  league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  week      INTEGER NOT NULL,
  posted_at TEXT NOT NULL,
  PRIMARY KEY (league_id, week)
);


CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  team_id    INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  PRIMARY KEY (message_id, team_id, emoji)
);

CREATE TABLE IF NOT EXISTS cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  fetched_at DOUBLE PRECISION NOT NULL
);

-- Added after the first release; these do nothing once the columns exist.
-- Pick clock: seconds per pick (NULL = none), when the current pick's clock started,
-- and when the commissioner paused the draft (NULL = running).
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS pick_seconds INTEGER;
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS pick_started_at TEXT;
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS draft_paused_at TEXT;
ALTER TABLE draft_picks ADD COLUMN IF NOT EXISTS auto SMALLINT NOT NULL DEFAULT 0;
-- Waiver settings as JSON (NULL = defaults: 4-hour turns, 8 AM–10 PM Eastern, Tuesdays).
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS waiver_json TEXT;

-- One row per week of waivers: the turn order, whose turn it is and how each turn went.
CREATE TABLE IF NOT EXISTS waiver_periods (
  league_id       TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  week            INTEGER NOT NULL,
  order_json      TEXT NOT NULL,
  turn            INTEGER NOT NULL DEFAULT 0,
  turn_started_at TEXT NOT NULL,
  results_json    TEXT NOT NULL DEFAULT '[]',
  opened_at       TEXT NOT NULL,
  closed_at       TEXT,
  PRIMARY KEY (league_id, week)
);

-- Direct messages: private, one team to another, inside a league.
CREATE TABLE IF NOT EXISTS direct_messages (
  id         SERIAL PRIMARY KEY,
  league_id  TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  from_team  INTEGER NOT NULL,
  to_team    INTEGER NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at    TEXT
);
CREATE INDEX IF NOT EXISTS direct_messages_to ON direct_messages(league_id, to_team);
CREATE INDEX IF NOT EXISTS direct_messages_from ON direct_messages(league_id, from_team);

-- Photos sent in a private message: only the two teams in the conversation can open them.
CREATE TABLE IF NOT EXISTS dm_images (
  id         SERIAL PRIMARY KEY,
  league_id  TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  from_team  INTEGER NOT NULL,
  to_team    INTEGER NOT NULL,
  mime       TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS image_id INTEGER;
ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS image_width INTEGER;
ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS image_height INTEGER;

-- Queued waiver claims: "add X, drop Y" in priority order, tried the moment the team's turn starts.
CREATE TABLE IF NOT EXISTS waiver_claims (
  id             SERIAL PRIMARY KEY,
  league_id      TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  team_id        INTEGER NOT NULL,
  priority       INTEGER NOT NULL,
  add_player_id  TEXT NOT NULL,
  drop_player_id TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS waiver_claims_team ON waiver_claims(league_id, team_id);

-- Team identity: logo choice (NULL = automatic, 'initials', 'sleeper', 'photo' or 'emoji:🦁'),
-- color (a palette id), motto, and when the uploaded photo last changed (for its URL).
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS lock_mode TEXT;
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS draft_at TEXT;
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS draft_window_json TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS logo TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS color TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS motto TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS photo_at TEXT;

-- Mona Lisa accounts: one username + PIN for every league. username_key is the lowercased
-- username (usernames are unique ignoring case). The phone number (E.164) is for PIN resets
-- by text; phone_verified_at is set once a code sent to it has been entered.
CREATE TABLE IF NOT EXISTS accounts (
  id                TEXT PRIMARY KEY,
  username          TEXT NOT NULL,
  username_key      TEXT NOT NULL UNIQUE,
  pin_hash          TEXT NOT NULL,
  phone             TEXT,
  phone_verified_at TEXT,
  created_at        TEXT NOT NULL
);
-- A session can be signed in to an account (all its teams) as well as to single teams by PIN.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE;
-- The account that owns a team; a linked team signs in only through its account.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS previous_team_id INTEGER;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS teams_account ON teams(account_id);
-- One team per account in each league.
CREATE UNIQUE INDEX IF NOT EXISTS teams_one_per_account ON teams(league_id, account_id) WHERE account_id IS NOT NULL;

-- Uploaded team photos (small, resized on the phone before upload), base64.
CREATE TABLE IF NOT EXISTS team_photos (
  team_id    INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Phone alerts (web push). One row per device that turned alerts on, owned by an account.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_account ON push_subscriptions(account_id);
-- Which alerts an account wants (JSON; NULL = the defaults in shared/alerts.ts).
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS alert_prefs TEXT;
-- Alerts already sent, so each one goes out once (on the clock for pick 14, lineup check for a day…).
CREATE TABLE IF NOT EXISTS alerts_sent (
  key TEXT PRIMARY KEY,
  at  TEXT NOT NULL
);
-- Who has the draft room open (seen in the last few seconds).
CREATE TABLE IF NOT EXISTS draft_presence (
  league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  team_id   INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  seen_at   TEXT NOT NULL,
  PRIMARY KEY (league_id, team_id)
);

-- Server settings that live in the database (the web push signing keys).
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Chat extras: polls, and a picture or clip on a message (KLIPY media or a meme from the meme maker).
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS gif_json TEXT;
-- Memes made with the in-app meme maker (shown in chat).
CREATE TABLE IF NOT EXISTS chat_images (
  id         SERIAL PRIMARY KEY,
  league_id  TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  team_id    INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  mime       TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_images_league ON chat_images(league_id);
CREATE TABLE IF NOT EXISTS chat_polls (
  message_id   INTEGER PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,
  options_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_poll_votes (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  team_id    INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  choice     INTEGER NOT NULL,
  PRIMARY KEY (message_id, team_id)
);

-- The draft report card, worked out once when the draft is over (JSON).
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS draft_report_json TEXT;
-- When the draft recap went up in chat (cleared if the draft is undone or reset).
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS draft_recap_at TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS draft_json TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS move_json TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS waiver_json TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS next_season_json TEXT;
-- One "who's up on waivers" post per turn (NULLs, every other message, don't collide).
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS waiver_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS chat_messages_waiver_key ON chat_messages(league_id, waiver_key);

-- Trades. trade_mode on the league: off, open, commissioner (NULL = commissioner) or vote.
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS trade_mode TEXT;
-- from_team offers give_json (player ids) for to_team's get_json. Status: proposed, review
-- (accepted, waiting on the commissioner or the league's veto window), done, declined,
-- cancelled, vetoed or failed (a player moved or a roster got too big before it went through).
CREATE TABLE IF NOT EXISTS trades (
  id             SERIAL PRIMARY KEY,
  league_id      TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  from_team      INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  to_team        INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  give_json      TEXT NOT NULL,
  get_json       TEXT NOT NULL,
  note           TEXT,
  status         TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  responded_at   TEXT,
  review_ends_at TEXT,
  closed_at      TEXT,
  result_note    TEXT
);
CREATE INDEX IF NOT EXISTS trades_league ON trades(league_id, status);
CREATE TABLE IF NOT EXISTS trade_votes (
  trade_id INTEGER NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  team_id  INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  veto     SMALLINT NOT NULL,
  PRIMARY KEY (trade_id, team_id)
);

-- League history: the season a league follows on from, and the trophy room's past seasons
-- (copied forward into each new season; the commissioner can add older ones by hand).
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS previous_league_id TEXT;
CREATE TABLE IF NOT EXISTS league_history (
  id                SERIAL PRIMARY KEY,
  league_id         TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  season            INTEGER NOT NULL,
  champion          TEXT NOT NULL,
  champion_manager  TEXT,
  points            DOUBLE PRECISION,
  runner_up         TEXT,
  top_scorer        TEXT,
  top_scorer_points DOUBLE PRECISION,
  note              TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS league_history_league ON league_history(league_id, season);

-- Draft queue: the players each manager wants, in order. When their pick clock runs out,
-- the autopick takes the first one still available.
CREATE TABLE IF NOT EXISTS draft_queue (
  team_id   INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  rank      INTEGER NOT NULL,
  PRIMARY KEY (team_id, player_id)
);
`;

// COUNT(*) and other int8 values come back as strings by default; they are small here.
pg.types.setTypeParser(20, (v: string) => Number(v));

/** Changes whenever SCHEMA does, so a deploy that adds a table or column runs it once. */
export const SCHEMA_VERSION = createHash('sha256').update(SCHEMA).digest('hex').slice(0, 16);

/**
 * The schema script, run as one simple query, which Postgres runs as one transaction:
 * - an advisory lock serializes concurrent first runs (and is released with the transaction,
 *   even through a pooler);
 * - `lock_timeout` makes the script give up quickly instead of making a user's request wait
 *   or deadlock on a table it locks (`ALTER TABLE ... IF NOT EXISTS` takes an exclusive lock on
 *   the table even when the column is already there);
 * - the last statement records which schema is now in place.
 */
export const SCHEMA_SCRIPT = `SELECT pg_advisory_xact_lock(7041503);
SET LOCAL lock_timeout = '500ms';
${SCHEMA}
INSERT INTO app_settings (key, value) VALUES ('schema_version', '${SCHEMA_VERSION}')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`;

const UNDEFINED_TABLE = '42P01';
const DEADLOCK = '40P01';
const LOCK_TIMEOUT = '55P03';

function errorCode(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

/** Postgres rolled the statement back because of a lock conflict; trying again is safe. */
export function isLockConflict(err: unknown): boolean {
  const code = errorCode(err);
  return code === DEADLOCK || code === LOCK_TIMEOUT;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Make sure the schema is in place before the first query. Every cold start used to run the
 * whole script, and its exclusive table locks deadlocked with requests already being served
 * by warm instances ("deadlock detected" on sign-in and league pages). Now a cold start only
 * reads the recorded version, which takes no lock that blocks anyone, and runs the script
 * only when the schema changed. If the script loses a lock conflict it waits and tries again.
 */
function withSchema(raw: DB, exec: (sql: string) => Promise<void>): DB {
  let ready: Promise<void> | null = null;
  const current = async () => {
    try {
      const row = await one<{ value: string }>(raw, `SELECT value FROM app_settings WHERE key = 'schema_version'`);
      return row?.value === SCHEMA_VERSION;
    } catch (err) {
      if (errorCode(err) === UNDEFINED_TABLE) return false; // a new, empty database
      throw err;
    }
  };
  const migrate = async () => {
    if (await current()) return;
    for (let attempt = 1; ; attempt++) {
      try {
        await exec(SCHEMA_SCRIPT);
        return;
      } catch (err) {
        if (!isLockConflict(err) || attempt >= 5) throw err;
        await sleep(200 * attempt);
      }
    }
  };
  const ensure = () =>
    (ready ??= migrate().catch((err) => {
      ready = null;
      throw err;
    }));
  return {
    async query(sql, params) {
      await ensure();
      return raw.query(sql, params);
    },
    async tx(fn) {
      await ensure();
      return raw.tx(fn);
    },
    close: () => raw.close(),
  };
}

/** A pooled connection that the server closed while it sat idle (Neon does this when it sleeps). */
function isDroppedConnection(err: unknown): boolean {
  const message = err instanceof Error ? err.message : '';
  const code = (err as { code?: string } | null)?.code;
  return code === 'ECONNRESET' || code === 'EPIPE' || /Connection terminated|connection.*closed/i.test(message);
}

/** Neon (or any Postgres) through node-postgres. */
export function createPgDatabase(connectionString: string): DB {
  const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
  // An idle client that loses its connection emits 'error' on the pool; without a listener
  // that would crash the process. The pool drops the client and opens a new one when needed.
  pool.on('error', (err) => console.warn('Postgres connection dropped:', err.message));
  const raw: DB = {
    async query(sql, params) {
      try {
        return (await pool.query(sql, params as unknown[])).rows;
      } catch (err) {
        // A single statement outside a transaction is rolled back on its own when it fails,
        // so it is safe to retry once on a fresh connection or after losing a lock conflict.
        if (!isDroppedConnection(err) && !isLockConflict(err)) throw err;
        if (isLockConflict(err)) await sleep(50);
        return (await pool.query(sql, params as unknown[])).rows;
      }
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: async (sql, params) => (await client.query(sql, params as unknown[])).rows });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  return withSchema(raw, async (sql) => {
    await pool.query(sql);
  });
}

/** Embedded Postgres (PGlite): in memory, or persisted to `dataDir`. */
export async function createPgliteDatabase(dataDir?: string): Promise<DB> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) {
    const fs = await import('node:fs');
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const lite = new PGlite(dataDir);
  // PGlite runs one statement at a time; serialize work so transactions don't interleave.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };
  const raw: DB = {
    query: (sql, params) => serial(async () => (await lite.query(sql, params as unknown[])).rows as never),
    tx: (fn) =>
      serial(() =>
        lite.transaction((t) => fn({ query: async (sql, params) => (await t.query(sql, params as unknown[])).rows as never })),
      ),
    close: () => lite.close(),
  };
  return withSchema(raw, async (sql) => {
    await serial(() => lite.exec(sql).then(() => undefined));
  });
}

/** DATABASE_URL (Vercel + Neon sets it) → Postgres; otherwise an embedded database. */
export async function openDatabase(env: NodeJS.ProcessEnv = process.env): Promise<DB> {
  const url = env.DATABASE_URL ?? env.POSTGRES_URL;
  if (url) return createPgDatabase(url);
  return createPgliteDatabase(env.PGLITE_DIR ?? './data/pglite');
}

export async function one<T>(q: Queryable, sql: string, params?: unknown[]): Promise<T | undefined> {
  return (await q.query<T>(sql, params))[0];
}

export function isUniqueViolation(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === '23505');
}

export function nowIso(): string {
  return new Date().toISOString();
}
