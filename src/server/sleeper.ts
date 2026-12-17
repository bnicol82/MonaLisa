/**
 * Thin, cached client for the public Sleeper API (https://docs.sleeper.com).
 * No auth is needed. Sleeper asks clients to stay under 1000 calls/minute and to
 * fetch the full player list at most once a day, so both are cached in the database.
 */
import { one, type DB } from './db.js';
import type { PlayerInfo, PlayerProfile, SleeperLeaguePreview, SleeperLeagueSummary } from '../shared/types.js';
import { isPosition } from '../shared/rules.js';
import { normalizeScoring, type StatLine } from '../shared/scoring.js';
import { toSleeperWeek, type SeasonType } from '../shared/weeks.js';
import { isNflTeam } from '../shared/nfl.js';

export type FetchJson = (url: string) => Promise<unknown>;

export class SleeperError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

const DAY = 86_400_000;
const PLAYERS_TTL = DAY;
const TRENDING_TTL = 60 * 60 * 1000;
const LIVE_STATS_TTL = 5 * 60_000;
const LEAGUE_TTL = 10 * 60_000;
const PROJECTIONS_TTL = 3 * 3_600_000;
const SCHEDULE_TTL = 10 * 60_000;
const SETTLED_SCORES_TTL = 3 * DAY;
const SEASON_STATS_TTL = 3 * 3_600_000;

/** One NFL game from Sleeper's schedule. */
export interface NflScheduleGame {
  id: string;
  week: number; // Sleeper's numbering: 1–18 regular, 1–4 post
  date: string | null;
  home: string;
  away: string;
  status: 'complete' | 'in_game' | 'pre_game';
}

/** Season totals kept for the team pages (everything else Sleeper sends is dropped). */
export const SEASON_STAT_KEYS = [
  'gp', 'pass_cmp', 'pass_att', 'pass_yd', 'pass_td', 'pass_int', 'pass_lng',
  'rush_att', 'rush_yd', 'rush_td', 'rush_lng',
  'rec', 'rec_tgt', 'rec_yd', 'rec_td', 'rec_lng',
  'fgm', 'fga', 'fgm_lng', 'xpm', 'xpa',
] as const;
export type SeasonLine = Partial<Record<(typeof SEASON_STAT_KEYS)[number], number>>;

interface PositionRow {
  team?: string | null;
  player_id?: string;
  stats?: Record<string, number | null> | null;
}

/**
 * Final (or live) points for every team in one week. Sleeper has no box-score endpoint, but
 * its weekly stats add up exactly: touchdowns (from the team defense row, which counts all of
 * the team's TDs) × 6, plus field goals and extra points (kickers, punters and anyone else),
 * two-point conversions, safeties and defensive two-point returns.
 */
export function teamPointsFromRows(rows: PositionRow[]): Record<string, number> {
  const pts: Record<string, number> = {};
  const add = (team: string | null | undefined, n: number) => {
    if (team && isNflTeam(team) && n) pts[team] = (pts[team] ?? 0) + n;
  };
  const defs = new Set<string>();
  for (const r of rows) {
    const s = r.stats ?? {};
    const v = (k: string) => Number(s[k] ?? 0) || 0;
    if (r.player_id && r.player_id === r.team) {
      defs.add(r.team);
      add(r.team, 6 * v('td') + 2 * v('safe') + 2 * v('def_2pt'));
    } else {
      add(r.team, 3 * v('fgm') + v('xpm') + 2 * (v('rush_2pt') + v('rec_2pt')));
    }
  }
  for (const team of defs) pts[team] ??= 0;
  return pts;
}

export const defaultFetchJson: FetchJson = async (url) => {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new SleeperError(`Sleeper responded ${res.status} for ${new URL(url).pathname}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
};

interface RawPlayer {
  player_id?: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  position?: string;
  fantasy_positions?: string[] | null;
  team?: string | null;
  active?: boolean;
  status?: string | null;
  injury_status?: string | null;
  search_rank?: number | null;
  number?: number | string | null;
  age?: number | null;
  years_exp?: number | null;
  college?: string | null;
  height?: string | number | null;
  weight?: string | number | null;
  injury_body_part?: string | null;
  injury_notes?: string | null;
  injury_start_date?: string | null;
  practice_participation?: string | null;
  depth_chart_position?: string | null;
  depth_chart_order?: number | null;
  news_updated?: number | null;
  espn_id?: number | string | null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

const EMPTY_PROFILE: PlayerProfile = {
  number: null,
  age: null,
  yearsExp: null,
  college: null,
  heightIn: null,
  weightLb: null,
  injuryBodyPart: null,
  injuryNotes: null,
  injuryStartDate: null,
  practice: null,
  depthChart: null,
  newsUpdated: null,
  espnId: null,
};

/** Status and bio fields for the player sheet; null when Sleeper has nothing useful. */
export function toPlayerProfile(raw: RawPlayer): PlayerProfile | null {
  const depthPos = text(raw.depth_chart_position);
  const depthOrder = num(raw.depth_chart_order);
  const profile: PlayerProfile = {
    number: num(raw.number),
    age: num(raw.age),
    yearsExp: num(raw.years_exp),
    college: text(raw.college),
    heightIn: num(raw.height),
    weightLb: num(raw.weight),
    injuryBodyPart: text(raw.injury_body_part),
    injuryNotes: text(raw.injury_notes),
    injuryStartDate: text(raw.injury_start_date),
    practice: text(raw.practice_participation),
    depthChart: depthPos && depthOrder != null ? `${depthPos}${depthOrder}` : null,
    newsUpdated: num(raw.news_updated),
    espnId: raw.espn_id != null && String(raw.espn_id).trim() ? String(raw.espn_id) : null,
  };
  return Object.values(profile).some((v) => v != null) ? profile : null;
}

export function toPlayerInfo(id: string, raw: RawPlayer): PlayerInfo | null {
  const positions = (raw.fantasy_positions?.length ? raw.fantasy_positions : [raw.position]).filter(isPosition);
  if (positions.length === 0) return null;
  const position = isPosition(raw.position) ? raw.position : positions[0];
  if (position !== 'DEF' && raw.active === false) return null;
  const name =
    position === 'DEF'
      ? `${raw.first_name ?? id} ${raw.last_name ?? ''}`.trim()
      : (raw.full_name ?? `${raw.first_name ?? ''} ${raw.last_name ?? ''}`.trim()) || id;
  return {
    id,
    name,
    position,
    positions,
    team: raw.team ?? (position === 'DEF' ? id : null),
    status: raw.status ?? null,
    injury: raw.injury_status ?? null,
    rank: typeof raw.search_rank === 'number' && raw.search_rank < 9_999_999 ? raw.search_rank : null,
  };
}

/** Sleeper has served weekly stats both as {player_id: stats} and as [{player_id, stats}]. */
export function normalizeWeekStats(raw: unknown): Record<string, StatLine> {
  const out: Record<string, StatLine> = {};
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (row && typeof row === 'object' && 'player_id' in row) {
        const r = row as { player_id: string; stats?: StatLine };
        if (r.stats) out[String(r.player_id)] = r.stats;
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [id, stats] of Object.entries(raw as Record<string, unknown>)) {
      if (stats && typeof stats === 'object') out[id] = stats as StatLine;
    }
  }
  return out;
}

export class SleeperClient {
  private readonly fetchJson: FetchJson;
  private readonly now: () => number;
  private players: { at: number; map: Map<string, PlayerInfo>; profiles: Map<string, PlayerProfile> } | null = null;
  private projections = new Map<string, { at: number; stats: Record<string, StatLine> }>();
  private inflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly db: DB,
    private readonly baseUrl = 'https://api.sleeper.app/v1',
    fetchJson: FetchJson = defaultFetchJson,
    now: () => number = Date.now,
  ) {
    this.fetchJson = fetchJson;
    this.now = now;
  }

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, '')}${path}`;
  }

  /** Sleeper's schedule and season-stat endpoints live outside /v1. */
  private rootUrl(path: string): string {
    return `${this.baseUrl.replace(/\/$/, '').replace(/\/v1$/, '')}${path}`;
  }

  private async getRoot(path: string): Promise<unknown> {
    try {
      return await this.fetchJson(this.rootUrl(path));
    } catch (err) {
      if (err instanceof SleeperError) throw err;
      throw new SleeperError(`Could not reach Sleeper: ${(err as Error).message}`);
    }
  }

  /**
   * Read-through cache. While the cached copy is fresh (younger than `fresh` ms,
   * or accepted by the `fresh` predicate) it is used; otherwise the API is tried
   * and, if that fails, the stale copy is returned with `stale: true`.
   */
  private async cached<T>(
    key: string,
    fresh: number | ((fetchedAt: number) => boolean),
    load: () => Promise<T>,
  ): Promise<{ value: T; stale: boolean }> {
    const row = await one<{ value: string; fetched_at: number }>(
      this.db,
      'SELECT value, fetched_at FROM cache WHERE key = $1',
      [key],
    );
    const isFresh = typeof fresh === 'number' ? (at: number) => this.now() - at < fresh : fresh;
    if (row && isFresh(row.fetched_at)) return { value: JSON.parse(row.value) as T, stale: false };

    let pending = this.inflight.get(key) as Promise<T> | undefined;
    if (!pending) {
      pending = load();
      this.inflight.set(key, pending);
    }
    try {
      const value = await pending;
      await this.db.query(
        `INSERT INTO cache (key, value, fetched_at) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at`,
        [key, JSON.stringify(value), this.now()],
      );
      return { value, stale: false };
    } catch (err) {
      if (row) return { value: JSON.parse(row.value) as T, stale: true };
      throw err instanceof SleeperError ? err : new SleeperError(`Could not reach Sleeper: ${(err as Error).message}`);
    } finally {
      this.inflight.delete(key);
    }
  }

  private async get(path: string): Promise<unknown> {
    try {
      return await this.fetchJson(this.url(path));
    } catch (err) {
      if (err instanceof SleeperError) throw err;
      throw new SleeperError(`Could not reach Sleeper: ${(err as Error).message}`);
    }
  }

  async getState(): Promise<{ season: string; season_type: string; week: number } | null> {
    const { value } = await this.cached('state:nfl', LEAGUE_TTL, () => this.get('/state/nfl'));
    return value as { season: string; season_type: string; week: number } | null;
  }

  async getUser(username: string): Promise<{ user_id: string; username: string; display_name: string; avatar: string | null } | null> {
    const user = await this.get(`/user/${encodeURIComponent(username.trim())}`);
    return (user as { user_id: string; username: string; display_name: string; avatar: string | null } | null) ?? null;
  }

  async getUserLeagues(userId: string, season: number): Promise<SleeperLeagueSummary[]> {
    const leagues = (await this.get(`/user/${encodeURIComponent(userId)}/leagues/nfl/${season}`)) as RawLeague[] | null;
    return (leagues ?? []).map(summarizeLeague);
  }

  async getLeaguePreview(leagueId: string): Promise<SleeperLeaguePreview> {
    const id = encodeURIComponent(leagueId);
    const [league, users, rosters] = await Promise.all([
      this.get(`/league/${id}`) as Promise<RawLeague | null>,
      this.get(`/league/${id}/users`) as Promise<RawLeagueUser[] | null>,
      this.get(`/league/${id}/rosters`) as Promise<RawRoster[] | null>,
    ]);
    if (!league) throw new SleeperError('Sleeper league not found.', 404);
    const rosterByOwner = new Map((rosters ?? []).filter((r) => r.owner_id).map((r) => [r.owner_id!, r]));
    const members = (users ?? []).map((u) => ({
      userId: u.user_id,
      displayName: u.display_name ?? u.user_id,
      teamName: u.metadata?.team_name?.trim() || null,
      avatar: u.avatar ?? null,
      rosterPlayerIds: (rosterByOwner.get(u.user_id)?.players ?? []).map(String),
    }));
    return {
      ...summarizeLeague(league),
      scoring: normalizeScoring(league.scoring_settings),
      rosterPositions: league.roster_positions ?? [],
      settings: league.settings ?? {},
      members,
    };
  }

  /** All fantasy-relevant NFL players (QB/RB/WR/TE/K/DEF), cached for a day. */
  async getPlayers(): Promise<Map<string, PlayerInfo>> {
    return (await this.loadPlayers()).map;
  }

  /** Injury, depth chart and bio details for one player (same daily download). */
  async getPlayerProfile(id: string): Promise<PlayerProfile | null> {
    return (await this.loadPlayers()).profiles.get(id) ?? null;
  }

  private async loadPlayers() {
    if (this.players && this.now() - this.players.at < PLAYERS_TTL) return this.players;
    // v2 adds profiles; the older 'players:nfl' rows are simply no longer read.
    const { value } = await this.cached('players:nfl:v2', PLAYERS_TTL, async () => {
      const raw = (await this.get('/players/nfl')) as Record<string, RawPlayer> | null;
      if (!raw || typeof raw !== 'object') throw new SleeperError('Sleeper returned no player data.');
      const list: PlayerInfo[] = [];
      const profiles: Record<string, Partial<PlayerProfile>> = {};
      for (const [id, p] of Object.entries(raw)) {
        const info = toPlayerInfo(id, p);
        if (!info) continue;
        list.push(info);
        const profile = info.position === 'DEF' ? null : toPlayerProfile(p);
        // Stored without empty fields to keep the cached copy small.
        if (profile) profiles[id] = Object.fromEntries(Object.entries(profile).filter(([, v]) => v != null));
      }
      return { list, profiles };
    });
    this.players = {
      at: this.now(),
      map: new Map(value.list.map((p) => [p.id, p])),
      profiles: new Map(Object.entries(value.profiles).map(([id, p]) => [id, { ...EMPTY_PROFILE, ...p }])),
    };
    return this.players;
  }

  /** The most added or dropped players across Sleeper in the last 24 hours (cached for an hour). */
  async getTrending(type: 'add' | 'drop', limit = 25): Promise<{ playerId: string; count: number }[]> {
    const { value } = await this.cached(`trending:${type}:${limit}`, TRENDING_TTL, async () => {
      const raw = await this.get(`/players/nfl/trending/${type}?lookback_hours=24&limit=${limit}`);
      return (Array.isArray(raw) ? raw : [])
        .map((r: { player_id?: unknown; count?: unknown }) => ({ playerId: String(r.player_id ?? ''), count: Number(r.count) || 0 }))
        .filter((r) => r.playerId);
    });
    return value;
  }

  /**
   * Stats for one Mona Lisa week (1–22). Once a week is final (`finalSince`, in
   * epoch ms, has passed) a copy fetched after that moment is kept for good;
   * weeks still in progress refresh every few minutes.
   */
  async getWeekStats(
    season: number,
    week: number,
    finalSince: number | null,
    maxAgeMs: number = LIVE_STATS_TTL,
  ): Promise<{ stats: Record<string, StatLine>; stale: boolean }> {
    const sw = toSleeperWeek(week);
    const key = `stats:${season}:${sw.seasonType}:${sw.week}`;
    const isFinal = finalSince != null && finalSince <= this.now();
    const fresh = (at: number) => (isFinal ? at >= finalSince! : this.now() - at < maxAgeMs);
    const { value, stale } = await this.cached(key, fresh, async () =>
      normalizeWeekStats(await this.get(`/stats/nfl/${sw.seasonType}/${season}/${sw.week}`)),
    );
    return { stats: value, stale };
  }

  /** The NFL schedule for a season (regular or post), refreshed every 10 minutes. */
  async getNflSchedule(season: number, type: SeasonType): Promise<NflScheduleGame[]> {
    const { value } = await this.cached(`nfl:schedule:${season}:${type}`, SCHEDULE_TTL, async () => {
      const raw = await this.getRoot(`/schedule/nfl/${type}/${season}`);
      const out: NflScheduleGame[] = [];
      for (const g of Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []) {
        // Placeholders ("TBD", "NFC Divisional (win)") and canceled games are left out.
        if (!isNflTeam(g.home) || !isNflTeam(g.away) || g.status === 'canceled') continue;
        const status = g.status === 'complete' ? 'complete' : g.status === 'pre_game' ? 'pre_game' : 'in_game';
        out.push({ id: String(g.game_id ?? `${g.week}-${g.away}-${g.home}`), week: Number(g.week), date: text(g.date), home: g.home, away: g.away, status });
      }
      return out;
    });
    return value;
  }

  /**
   * Points for every team that played in one Sleeper week. Weeks whose games are all over
   * are kept for days (only stat corrections could change them); others refresh every 5 minutes.
   */
  async getNflWeekScores(season: number, type: SeasonType, week: number, settled: boolean): Promise<Record<string, number>> {
    const key = `nfl:scores:${season}:${type}:${week}`;
    const { value } = await this.cached(key, settled ? SETTLED_SCORES_TTL : LIVE_STATS_TTL, async () => {
      const query = (positions: string[]) =>
        this.getRoot(`/stats/nfl/${season}/${week}?season_type=${type}&${positions.map((p) => `position%5B%5D=${p}`).join('&')}`);
      const groups = await Promise.all([query(['DEF']), query(['K', 'P']), query(['QB', 'RB', 'WR', 'TE'])]);
      return teamPointsFromRows(groups.flatMap((g) => (Array.isArray(g) ? (g as PositionRow[]) : [])));
    });
    return value;
  }

  /** Regular-season totals for every QB/RB/WR/TE/K (refreshed every few hours). */
  async getNflSeasonStats(season: number): Promise<Record<string, SeasonLine>> {
    const { value } = await this.cached(`nfl:season:${season}:regular`, SEASON_STATS_TTL, async () => {
      const positions = ['QB', 'RB', 'WR', 'TE', 'K'].map((p) => `position%5B%5D=${p}`).join('&');
      const raw = await this.getRoot(`/stats/nfl/${season}?season_type=regular&${positions}`);
      const out: Record<string, SeasonLine> = {};
      for (const r of Array.isArray(raw) ? (raw as PositionRow[]) : []) {
        if (!r.player_id || !r.stats || !(Number(r.stats.gp) > 0)) continue;
        const line: SeasonLine = {};
        for (const k of SEASON_STAT_KEYS) {
          const n = Number(r.stats[k]);
          if (Number.isFinite(n) && n !== 0) line[k] = n;
        }
        out[r.player_id] = line;
      }
      return out;
    });
    return value;
  }

  /**
   * Sleeper's projected stat lines for one Mona Lisa week, refreshed every few hours.
   * Kept in memory too, since every lineup and player list asks for them.
   */
  async getWeekProjections(season: number, week: number): Promise<Record<string, StatLine>> {
    const sw = toSleeperWeek(week);
    const key = `proj:${season}:${sw.seasonType}:${sw.week}`;
    const memo = this.projections.get(key);
    if (memo && this.now() - memo.at < PROJECTIONS_TTL) return memo.stats;
    const { value } = await this.cached(key, PROJECTIONS_TTL, async () =>
      normalizeWeekStats(await this.get(`/projections/nfl/${sw.seasonType}/${season}/${sw.week}`)),
    );
    this.projections.set(key, { at: this.now(), stats: value });
    return value;
  }
}

interface RawLeague {
  league_id: string;
  name?: string;
  season?: string;
  status?: string;
  total_rosters?: number;
  avatar?: string | null;
  scoring_settings?: Record<string, unknown>;
  roster_positions?: string[];
  settings?: Record<string, unknown>;
}

interface RawLeagueUser {
  user_id: string;
  display_name?: string;
  avatar?: string | null;
  metadata?: { team_name?: string };
}

interface RawRoster {
  roster_id: number;
  owner_id?: string | null;
  players?: string[] | null;
}

function summarizeLeague(l: RawLeague): SleeperLeagueSummary {
  return {
    leagueId: String(l.league_id),
    name: l.name ?? 'Sleeper league',
    season: String(l.season ?? ''),
    status: l.status ?? '',
    totalRosters: l.total_rosters ?? 0,
    avatar: l.avatar ?? null,
  };
}
