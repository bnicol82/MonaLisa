/**
 * Headlines from ESPN's public news feeds (no key needed, but unofficial, so they can change):
 * ESPN Fantasy's player notes (a short update plus analysis, from RotoWire) and stories tagged
 * with a team. Cached for half an hour; if ESPN can't be reached, the last copy is used.
 */
import { one, type DB } from './db.js';
import { HttpError, notFound } from './errors.js';
import type { FetchJson } from './sleeper.js';
import { espnTeam } from '../shared/nfl.js';
import { espnWeek, gameRemaining } from '../shared/locks.js';
import type { GameStatus, NewsFeed, NewsItem } from '../shared/types.js';

const NEWS_TTL = 30 * 60_000;
const ROSTER_TTL = 24 * 3_600_000;
const MAX_ITEMS = 8;
const SUMMARY_CHARS = 600;

/** How long a scoreboard stays fresh: seconds while games are on, longer when nothing is close. */
function scoreboardTtl(games: GameStatus[], now: number): number {
  if (games.some((g) => g.state === 'in')) return 30_000;
  const soon = games.some((g) => g.state === 'pre' && Date.parse(g.kickoff) - now < 3 * 3_600_000);
  if (soon) return 60_000;
  // Final scores stay put once every game of the week is over (stat fixes don't change them).
  if (games.length && games.every((g) => g.state === 'post')) return 6 * 3_600_000;
  return 30 * 60_000;
}

/** ESPN writes Washington as WSH; Sleeper (and Mona Lisa) as WAS. */
const fromEspnTeam = (abbr: string) => (abbr === 'WSH' ? 'WAS' : abbr);

interface RawEvent {
  id?: string;
  date?: string;
  competitions?: {
    status?: { period?: number; displayClock?: string; type?: { state?: string; shortDetail?: string } };
    competitors?: { homeAway?: string; score?: string; team?: { abbreviation?: string } }[];
  }[];
}

export function toGameStatus(e: RawEvent, week: number): GameStatus | null {
  const c = e.competitions?.[0];
  const kickoff = e.date ? Date.parse(e.date) : NaN;
  const home = c?.competitors?.find((t) => t.homeAway === 'home');
  const away = c?.competitors?.find((t) => t.homeAway === 'away');
  const h = home?.team?.abbreviation;
  const a = away?.team?.abbreviation;
  if (!c || !Number.isFinite(kickoff) || !h || !a || [h, a].some((t) => t === 'TBD' || t === 'AFC' || t === 'NFC')) return null;
  const raw = c.status?.type?.state;
  const state: GameStatus['state'] = raw === 'in' || raw === 'post' ? raw : 'pre';
  const detail = c.status?.type?.shortDetail ?? '';
  const score = (v: string | undefined) => (state === 'pre' || v == null || v === '' ? null : Number(v));
  return {
    id: String(e.id ?? `${a}@${h}`),
    week,
    kickoff: new Date(kickoff).toISOString(),
    state,
    detail,
    remaining: gameRemaining(state, c.status?.period ?? 0, c.status?.displayClock ?? '0:00', detail),
    home: fromEspnTeam(h),
    away: fromEspnTeam(a),
    homeScore: score(home?.score),
    awayScore: score(away?.score),
  };
}

export const espnFetchJson: FetchJson = async (url) => {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`ESPN responded ${res.status}`);
  return res.json();
};

interface RawArticle {
  id?: number | string;
  type?: string;
  headline?: string;
  description?: string;
  story?: string;
  published?: string;
  premium?: boolean;
  playerId?: number | string;
  links?: { web?: { href?: string } };
  images?: { url?: string; width?: number }[];
  categories?: { type?: string; teamId?: number | string }[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };

/** Plain text from ESPN's HTML-ish fields. */
export function plainText(html: string | null | undefined): string {
  return (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
      if (code[0] === '#') {
        const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[code.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(text: string, max = SUMMARY_CHARS): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).trimEnd()}…`;
}

const httpsUrl = (href: string | undefined): string | null => {
  if (!href) return null;
  const url = href.replace(/^http:\/\//, 'https://');
  return /^https:\/\/[^\s"]+$/.test(url) ? url : null;
};

const LABELS: Record<string, string> = { Media: 'Video', Preview: 'Preview', Recap: 'Recap', HeadlineNews: 'Headline' };

export function toNewsItem(a: RawArticle): NewsItem | null {
  const headline = plainText(a.headline);
  const published = a.published && !Number.isNaN(Date.parse(a.published)) ? new Date(a.published).toISOString() : null;
  if (!headline || !published || a.premium) return null;
  const note = a.type === 'Rotowire';
  const summary = (note ? plainText(a.story) : plainText(a.description)).replace(/^[—–-]\s*/, '');
  const image = note
    ? null
    : ([...(a.images ?? [])].filter((i) => httpsUrl(i.url)).sort((x, y) => (x.width ?? 9999) - (y.width ?? 9999))[0]?.url ?? null);
  return {
    id: String(a.id ?? headline),
    kind: note ? 'note' : a.type === 'Media' ? 'video' : 'story',
    label: note ? 'Fantasy note' : (LABELS[a.type ?? ''] ?? 'Story'),
    headline,
    summary: summary && summary !== headline ? clip(summary) : null,
    published,
    url: httpsUrl(a.links?.web?.href),
    image: httpsUrl(image ?? undefined),
  };
}

/** "Deebo Samuel Sr." → "deebo samuel"; "Ja'Marr Chase" → "jamarr chase". */
export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’`-]/g, '')
    .split(/\s+/)
    .filter((w) => w && !['jr', 'sr', 'ii', 'iii', 'iv', 'v'].includes(w))
    .join(' ');
}

const newestFirst = (a: NewsItem, b: NewsItem) => Date.parse(b.published) - Date.parse(a.published);

function unique(items: (NewsItem | null)[]): NewsItem[] {
  const seen = new Set<string>();
  return items.filter((i): i is NewsItem => i != null && !seen.has(i.id) && Boolean(seen.add(i.id)));
}

export class EspnClient {
  private inflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly db: DB,
    private readonly baseUrl = 'https://site.api.espn.com/apis',
    private readonly fetchJson: FetchJson = espnFetchJson,
    private readonly now: () => number = Date.now,
  ) {}

  /** Fantasy notes and stories about one player (by ESPN player id), the latest note first. */
  async playerNews(espnId: string): Promise<NewsFeed> {
    if (!/^\d{1,12}$/.test(espnId)) throw notFound('No ESPN news for this player.');
    const items = await this.cached(`espn:player:${espnId}`, NEWS_TTL, async () => {
      const raw = (await this.fetchJson(`${this.base}/fantasy/v2/games/ffl/news/players?limit=12&playerId=${espnId}`)) as {
        feed?: RawArticle[];
      } | null;
      const feed = (raw?.feed ?? []).filter((a) => a.playerId == null || String(a.playerId) === espnId);
      const items = unique(feed.map(toNewsItem)).sort(newestFirst);
      // The latest fantasy note (the update plus analysis) goes on top.
      const note = items.find((i) => i.kind === 'note');
      return (note ? [note, ...items.filter((i) => i !== note)] : items).slice(0, MAX_ITEMS);
    });
    return { items, moreUrl: `https://www.espn.com/nfl/player/_/id/${espnId}` };
  }

  /** Stories, videos and previews tagged with one team, the ones mainly about it first. */
  async teamNews(abbr: string): Promise<NewsFeed> {
    const team = espnTeam(abbr);
    if (!team) throw notFound('Unknown NFL team.');
    const items = await this.cached(`espn:team:${abbr}`, NEWS_TTL, async () => {
      const raw = (await this.fetchJson(`${this.base}/site/v2/sports/football/nfl/news?team=${team.id}&limit=30`)) as {
        articles?: RawArticle[];
      } | null;
      const focused: RawArticle[] = [];
      const broad: RawArticle[] = [];
      for (const a of raw?.articles ?? []) {
        const teams = new Set((a.categories ?? []).filter((c) => c.type === 'team').map((c) => String(c.teamId)));
        if (!teams.has(String(team.id))) continue;
        (teams.size <= 3 ? focused : broad).push(a);
      }
      const main = unique(focused.map(toNewsItem)).sort(newestFirst);
      const rest = unique(broad.map(toNewsItem)).sort(newestFirst);
      return unique([...main, ...rest]).slice(0, MAX_ITEMS);
    });
    return { items, moreUrl: team.url };
  }

  /** Every game of a Mona Lisa week with kickoff times and live status. */
  async scoreboard(season: number, week: number): Promise<GameStatus[]> {
    const w = espnWeek(week);
    return this.cached(
      `espn:scoreboard:${season}:${w.seasonType}:${w.week}`,
      (games: GameStatus[]) => scoreboardTtl(games, this.now()),
      async () => {
        const raw = (await this.fetchJson(
          `${this.base}/site/v2/sports/football/nfl/scoreboard?dates=${season}&seasontype=${w.seasonType}&week=${w.week}`,
        )) as { events?: RawEvent[] } | null;
        return (raw?.events ?? []).map((e) => toGameStatus(e, week)).filter((g): g is GameStatus => g != null);
      },
      'Couldn’t reach ESPN for the NFL schedule right now.',
    );
  }

  /**
   * ESPN's id for a player who Sleeper has no ESPN id for (most of them), found by name on
   * their NFL team's ESPN roster (kept for a day).
   */
  async findPlayerId(team: string, name: string): Promise<string | null> {
    const t = espnTeam(team);
    if (!t) return null;
    const roster = await this.cached(`espn:roster:${team}`, ROSTER_TTL, async () => {
      const raw = (await this.fetchJson(`${this.base}/site/v2/sports/football/nfl/teams/${t.id}/roster`)) as {
        athletes?: { items?: { id?: string | number; fullName?: string; displayName?: string }[] }[];
      } | null;
      const ids: Record<string, string> = {};
      for (const group of raw?.athletes ?? []) {
        for (const a of group.items ?? []) {
          const key = nameKey(a.fullName ?? a.displayName ?? '');
          if (key && a.id != null && !(key in ids)) ids[key] = String(a.id);
        }
      }
      return ids;
    });
    return roster[nameKey(name)] ?? null;
  }

  private get base(): string {
    return this.baseUrl.replace(/\/$/, '');
  }

  private async cached<T>(
    key: string,
    ttl: number | ((value: T) => number),
    load: () => Promise<T>,
    failure = 'Couldn’t reach ESPN for news right now.',
  ): Promise<T> {
    const row = await one<{ value: string; fetched_at: number }>(this.db, 'SELECT value, fetched_at FROM cache WHERE key = $1', [key]);
    if (row) {
      const value = JSON.parse(row.value) as T;
      const fresh = typeof ttl === 'function' ? ttl(value) : ttl;
      if (this.now() - row.fetched_at < fresh) return value;
    }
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
      return value;
    } catch {
      if (row) return JSON.parse(row.value) as T;
      throw new HttpError(502, failure);
    } finally {
      this.inflight.delete(key);
    }
  }
}
