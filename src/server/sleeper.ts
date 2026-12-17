/**
 * Thin, cached client for the public Sleeper API (https://docs.sleeper.com).
 * No auth is needed. Sleeper asks clients to stay under 1000 calls/minute and to
 * fetch the full player list at most once a day, so both are cached in the database.
 */
import { one, type DB } from './db.js';
import type { PlayerInfo, SleeperLeaguePreview, SleeperLeagueSummary } from '../shared/types.js';
import { isPosition } from '../shared/rules.js';
import { normalizeScoring, type StatLine } from '../shared/scoring.js';
import { toSleeperWeek } from '../shared/weeks.js';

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
const LIVE_STATS_TTL = 5 * 60_000;
const LEAGUE_TTL = 10 * 60_000;
const PROJECTIONS_TTL = 3 * 3_600_000;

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
  private players: { at: number; map: Map<string, PlayerInfo> } | null = null;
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
    if (this.players && this.now() - this.players.at < PLAYERS_TTL) return this.players.map;
    const { value } = await this.cached('players:nfl', PLAYERS_TTL, async () => {
      const raw = (await this.get('/players/nfl')) as Record<string, RawPlayer> | null;
      if (!raw || typeof raw !== 'object') throw new SleeperError('Sleeper returned no player data.');
      const list: PlayerInfo[] = [];
      for (const [id, p] of Object.entries(raw)) {
        const info = toPlayerInfo(id, p);
        if (info) list.push(info);
      }
      return list;
    });
    this.players = { at: this.now(), map: new Map(value.map((p) => [p.id, p])) };
    return this.players.map;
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
  ): Promise<{ stats: Record<string, StatLine>; stale: boolean }> {
    const sw = toSleeperWeek(week);
    const key = `stats:${season}:${sw.seasonType}:${sw.week}`;
    const isFinal = finalSince != null && finalSince <= this.now();
    const fresh = (at: number) => (isFinal ? at >= finalSince! : this.now() - at < LIVE_STATS_TTL);
    const { value, stale } = await this.cached(key, fresh, async () =>
      normalizeWeekStats(await this.get(`/stats/nfl/${sw.seasonType}/${season}/${sw.week}`)),
    );
    return { stats: value, stale };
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
