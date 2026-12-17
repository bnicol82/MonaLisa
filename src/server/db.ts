import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS leagues (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  season            INTEGER NOT NULL,
  start_week        INTEGER NOT NULL,
  max_teams         INTEGER NOT NULL,
  bench_slots       INTEGER NOT NULL,
  bench_auto        INTEGER NOT NULL DEFAULT 1,
  scoring_json      TEXT NOT NULL,
  scoring_source    TEXT NOT NULL,
  sleeper_league_id TEXT,
  invite_code       TEXT NOT NULL UNIQUE,
  allow_free_agency INTEGER NOT NULL DEFAULT 1,
  draft_status      TEXT NOT NULL DEFAULT 'pre',
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  league_id       TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  manager_name    TEXT NOT NULL,
  sleeper_user_id TEXT,
  avatar          TEXT,
  pin_hash        TEXT,
  is_commissioner INTEGER NOT NULL DEFAULT 0,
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
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE TABLE IF NOT EXISTS cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
`;

export function openDatabase(file: string): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

export function nowIso(): string {
  return new Date().toISOString();
}
