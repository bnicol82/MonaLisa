/**
 * League logic: creation, teams, weekly lineups and locks, the snake draft,
 * free-agent moves, Sleeper imports and scoring.
 */
import { isUniqueViolation, nowIso, one, type DB, type Queryable } from './db.js';
import { SleeperClient, type NflScheduleGame, type SeasonLine } from './sleeper.js';
import { EspnClient } from './espn.js';
import { isEmoji, readLogo, teamColor, writeLogo, type LogoChoice } from '../shared/profile.js';
import { NFL_TEAMS, isNflTeam } from '../shared/nfl.js';
import { expectedGames, expectedGamesLeft, teamAlive, teamOutlooks, type TeamOutlook } from '../shared/outlook.js';
import type { MockPlayer, MockPool } from '../shared/mock.js';
import { maxGames, pathOdds, type PathPlayer } from '../shared/paths.js';
import { gameStatLine } from '../shared/statline.js';
import { draftReport, type DraftReportCore, type ReportPick } from '../shared/report.js';
import { seasonAwards } from '../shared/history.js';
import {
  MAX_TRADE_PLAYERS,
  OPEN_TRADE_STATUSES,
  TRADE_NOTE_MAX,
  TRADE_REVIEW_HOURS,
  readTradeMode,
  vetoesNeeded,
  type TradeMode,
  type TradeStatus,
} from '../shared/trades.js';
import { computeStandings, fmtRecord, isFinal, type NflGame, type NflStandingsResult, type PlayoffMark } from '../shared/standings.js';
import { hashPin, randomCode, randomId, verifyPin } from './auth.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { ACCOUNT_TEAM_MESSAGE } from '../shared/account.js';
import { CHAT_MAX_LENGTH, CHAT_REACTIONS, POSITIONS, clampTeams, defaultBenchSlots, isEligibleForSlot, rosterSize } from '../shared/rules.js';
import {
  computePoints,
  roundPoints,
  DEFAULT_SCORING_PRESET,
  SCORING_PRESETS,
  type ScoringPreset,
  type ScoringSettings,
  type StatLine,
} from '../shared/scoring.js';
import { defaultLockTime, leagueWeeks, weekLabel, weekShortLabel } from '../shared/weeks.js';
import { lockChecker, lockedMoveProblem, readLockMode, weekWindow } from '../shared/locks.js';
import { fillLineup, optimalLineup, sanitizeLineup, validateLineup, type LineupSlots, type RosterEntry } from '../shared/lineup.js';
import { lineupProblems, type LineupProblem } from '../shared/lineup-check.js';
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_OPTION_MAX, chatImagePath, isKlipyUrl, mentionedTeams } from '../shared/chat.js';
import {
  MAX_PICK_SECONDS,
  MIN_PICK_SECONDS,
  SLOW_DRAFT_SECONDS,
  chooseAutopick,
  pickClockLabel,
  readDraftWindow,
  shuffle,
  snakeOrder,
  type DraftWindow,
} from '../shared/draft.js';
import {
  addClockTime,
  clockRunning,
  clockTimeBetween,
  subtractClockTime,
  fmtWaiverTime,
  fmtWaiverDate,
  nextOpenTime,
  nextRunning,
  turnSlots,
  readWaiverSettings,
  type WaiverSettings,
} from '../shared/waivers.js';
import { droppedFor, type LeagueTransaction } from '../shared/transactions.js';
import { MAX_WAIVER_CLAIMS } from '../shared/types.js';
import type {
  ChatGif,
  ChatMove,
  ChatWaiverTurn,
  RenewOptions,
  LastSeasonOrder,
  ChatPoll,
  ChatResponse,
  RecapResponse,
  DraftQueue,
  DraftReport,
  HistoryEntry,
  HistoryResponse,
  TradeView,
  TradesResponse,
  TransactionsResponse,
  DraftState,
  DraftStatus,
  GameStatus,
  LeagueDetail,
  LiveResponse,
  LiveStarter,
  LiveState,
  LockMode,
  PlayerDetail,
  PathsGame,
  RecapAward,
  WrappedResponse,
  PathsGroup,
  PathsResponse,
  PathsTeam,
  PlayerInfo,
  RosterPlayer,
  SearchPlayer,
  ScoresResponse,
  TeamDetail,
  TeamSummary,
  TeamWeekScore,
  TeamWeekView,
  TrendingResponse,
  NflDepthSlot,
  NflInjury,
  NflScheduleItem,
  NflStandings,
  NflStatTable,
  NflTeamDetail,
  NewsFeed,
  WaiverState,
  WaiverSummary,
  WaiverClaim,
  DirectMessage,
  DmInbox,
  WaiverTurnResult,
  WeekInfo,
  PlayerSort,
  PlayoffFilter,
  LeagueGlance,
} from '../shared/types.js';

/** The draft room polls every 3 seconds; save presence at most this often per team. */
const PRESENCE_SAVE_MS = 8_000;
/** Someone counts as in the draft room if seen this recently. */
const PRESENCE_TTL_MS = 25_000;
/** The most players a draft queue holds. */
const MAX_QUEUE = 50;

/** Weeks this close to now (by their usual lock time) take kickoff times from the NFL schedule. */
const SCHEDULE_WINDOW_MS = 9 * 86_400_000;
/** How long one server instance reuses a week's games before asking the cache again. */
const GAMES_MEMO_MS = 15_000;

/** A week's stats are treated as final (stat corrections included) this long after it locks. */
export const WEEK_FINAL_AFTER_MS = 7 * 86_400_000;

export interface LeagueRow {
  id: string;
  name: string;
  season: number;
  start_week: number;
  max_teams: number;
  bench_slots: number;
  bench_auto: number;
  scoring_json: string;
  scoring_source: string;
  sleeper_league_id: string | null;
  invite_code: string;
  allow_free_agency: number;
  draft_status: DraftStatus;
  created_at: string;
  pick_seconds: number | null;
  pick_started_at: string | null;
  draft_paused_at: string | null;
  waiver_json: string | null;
  lock_mode: string | null;
  draft_at: string | null;
  draft_window_json: string | null;
  draft_report_json: string | null;
  draft_recap_at: string | null;
  trade_mode: string | null;
  previous_league_id: string | null;
}

interface WaiverRow {
  league_id: string;
  week: number;
  order_json: string;
  turn: number;
  turn_started_at: string;
  results_json: string;
  opened_at: string;
  closed_at: string | null;
}

export interface TeamRow {
  id: number;
  league_id: string;
  name: string;
  manager_name: string;
  sleeper_user_id: string | null;
  avatar: string | null;
  pin_hash: string | null;
  account_id: string | null;
  is_commissioner: number;
  draft_slot: number | null;
  previous_team_id: number | null;
  created_at: string;
  logo: string | null;
  color: string | null;
  motto: string | null;
  photo_at: string | null;
}

interface RosterRow {
  team_id: number;
  player_id: string;
  acquired_via: string;
}

interface TradeRow {
  id: number;
  league_id: string;
  from_team: number;
  to_team: number;
  give_json: string;
  get_json: string;
  note: string | null;
  status: TradeStatus;
  created_at: string;
  responded_at: string | null;
  review_ends_at: string | null;
  closed_at: string | null;
  result_note: string | null;
}

function parseIds(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export interface Actor {
  teamId: number | null;
  /** The commissioner or a co-commissioner: runs the league. */
  isCommissioner: boolean;
  /** The commissioner (not a co-commissioner): can also name co-commissioners. */
  isHeadCommissioner?: boolean;
}

export interface CreateLeagueInput {
  name: string;
  season: number;
  startWeek: number;
  maxTeams: number;
  benchSlots?: number | null;
  allowFreeAgency: boolean;
  scoringPreset?: ScoringPreset;
  sleeperLeagueId?: string | null;
  importMembers?: boolean;
  importRosters?: boolean;
  /** Which Sleeper member the creator is, when importing members. */
  mySleeperUserId?: string | null;
  /** pin: the team PIN, needed only when the creator isn't signed in to an account. */
  team: { name: string; managerName: string; pin?: string };
}

type SavedLineups = Map<number, LineupSlots>; // week → slots

const MAX_PHOTO_BYTES = 300_000;

/** Names for practice teams the commissioner adds to fill a league for a test draft. */
const PRACTICE_TEAMS = [
  'The Smiling Sfumatos',
  'Vitruvian Men',
  'Starry Night Raiders',
  'Girl with a Pearl Helmet',
  'The Persistence of Defense',
  'Water Lily Wranglers',
  'The Scream Team',
  'American Gothic Blitz',
];

/** The image in a data URL, if it really is a JPEG, PNG or WebP (checked by its first bytes). */
/** Memes are drawn at 720 px and sent as JPEG; this leaves plenty of room. */
const MAX_MEME_BYTES = 450_000;

function decodeImage(dataUrl: string): { mime: string; bytes: Buffer } | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl.trim());
  if (!m) return null;
  const bytes = Buffer.from(m[2]!, 'base64');
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  const mime = isJpeg ? 'image/jpeg' : isPng ? 'image/png' : isWebp ? 'image/webp' : null;
  return mime ? { mime, bytes } : null;
}

interface DmRow {
  id: number;
  from_team: number;
  body: string;
  created_at: string;
  image_id: number | null;
  image_width: number | null;
  image_height: number | null;
}

function dmMessage(leagueId: string, r: DmRow): DirectMessage {
  return {
    id: r.id,
    fromTeamId: r.from_team,
    body: r.body,
    createdAt: r.created_at,
    photo: r.image_id
      ? { url: `/api/leagues/${encodeURIComponent(leagueId)}/dm-images/${r.image_id}`, width: r.image_width ?? 720, height: r.image_height ?? 720 }
      : null,
  };
}

export class LeagueService {
  readonly espn: EspnClient;

  constructor(
    readonly db: DB,
    readonly sleeper: SleeperClient,
    readonly now: () => Date = () => new Date(),
    espn?: EspnClient,
  ) {
    this.espn = espn ?? new EspnClient(db, process.env.ESPN_BASE_URL ?? undefined);
  }

  // ------------------------------------------------------------------ reads

  async league(id: string, q: Queryable = this.db): Promise<LeagueRow> {
    const row = await one<LeagueRow>(q, 'SELECT * FROM leagues WHERE id = $1', [id]);
    if (!row) throw notFound('League not found.');
    return row;
  }

  async leagueByInvite(code: string): Promise<LeagueRow> {
    const row = await one<LeagueRow>(this.db, 'SELECT * FROM leagues WHERE invite_code = $1', [code.trim().toUpperCase()]);
    if (!row) throw notFound('No league uses that invite code.');
    return row;
  }

  teams(leagueId: string, q: Queryable = this.db): Promise<TeamRow[]> {
    return q.query<TeamRow>('SELECT * FROM teams WHERE league_id = $1 ORDER BY COALESCE(draft_slot, 999), id', [leagueId]);
  }

  async team(leagueId: string, teamId: number, q: Queryable = this.db): Promise<TeamRow> {
    const row = await one<TeamRow>(q, 'SELECT * FROM teams WHERE id = $1 AND league_id = $2', [teamId, leagueId]);
    if (!row) throw notFound('Team not found.');
    return row;
  }

  scoring(league: LeagueRow): ScoringSettings {
    return JSON.parse(league.scoring_json) as ScoringSettings;
  }

  async actor(leagueId: string, teamId: number | null): Promise<Actor> {
    if (teamId == null) return { teamId: null, isCommissioner: false };
    const row = await one<{ is_commissioner: number }>(
      this.db,
      'SELECT is_commissioner FROM teams WHERE id = $1 AND league_id = $2',
      [teamId, leagueId],
    );
    if (!row) return { teamId: null, isCommissioner: false };
    // 1 = the commissioner, 2 = a co-commissioner (same powers, except naming co-commissioners).
    return { teamId, isCommissioner: row.is_commissioner >= 1, isHeadCommissioner: row.is_commissioner === 1 };
  }

  async weeks(league: LeagueRow, q: Queryable = this.db): Promise<WeekInfo[]> {
    return (await this.weeksWithGames(league, q)).weeks;
  }

  /**
   * The league's weeks with when each starts and closes. With game-time locks, weeks near today
   * take their times from the NFL schedule (and the games come back too); otherwise, and when
   * the schedule can't be loaded, the league's week lock times apply.
   */
  async weeksWithGames(league: LeagueRow, q: Queryable = this.db): Promise<{ weeks: WeekInfo[]; games: Map<number, GameStatus[]> }> {
    const rows = await q.query<{ week: number; lock_at: string | null }>(
      'SELECT week, lock_at FROM week_locks WHERE league_id = $1',
      [league.id],
    );
    const byWeek = new Map(rows.map((r) => [r.week, r.lock_at]));
    const now = this.now().getTime();
    const mode = readLockMode(league.lock_mode);
    const base = leagueWeeks(league.start_week).map((week) => ({
      week,
      weekLockAt: byWeek.has(week) ? byWeek.get(week)! : defaultLockTime(league.season, week).toISOString(),
    }));
    // Only weeks within ~9 days of now need the schedule: earlier ones are over, later ones haven't started.
    const near = (week: number) => Math.abs(defaultLockTime(league.season, week).getTime() - now) < SCHEDULE_WINDOW_MS;
    const games = new Map<number, GameStatus[]>();
    await Promise.all(
      base
        .filter((b) => mode === 'game' && near(b.week))
        .map(async (b) => {
          const list = await this.weekGames(league.season, b.week);
          if (list?.length) games.set(b.week, list);
        }),
    );
    const weeks = base.map(({ week, weekLockAt }) => ({
      week,
      label: weekLabel(week),
      short: weekShortLabel(week),
      weekLockAt,
      ...weekWindow(mode, weekLockAt, games.get(week) ?? null, now),
    }));
    return { weeks, games };
  }

  private gamesMemo = new Map<string, { at: number; value: Promise<GameStatus[] | null> }>();

  /** A week's NFL games from ESPN (memoized briefly per instance), or null if ESPN can't be reached. */
  weekGames(season: number, week: number): Promise<GameStatus[] | null> {
    const key = `${season}:${week}`;
    const now = this.now().getTime();
    const memo = this.gamesMemo.get(key);
    if (memo && now - memo.at < GAMES_MEMO_MS) return memo.value;
    const value = this.espn.scoreboard(season, week).catch(() => null);
    this.gamesMemo.set(key, { at: now, value });
    return value;
  }

  /** Is a player locked in this week right now? */
  private lockFor(league: LeagueRow, week: WeekInfo, games: GameStatus[] | null, players: Map<string, PlayerInfo>) {
    return lockChecker(readLockMode(league.lock_mode), week, games, (id) => players.get(id)?.team ?? null, this.now().getTime());
  }

  toTeamSummary(t: TeamRow): TeamSummary {
    const choice = readLogo(t.logo);
    const photoUrl = t.photo_at ? `/api/leagues/${t.league_id}/teams/${t.id}/photo?v=${Date.parse(t.photo_at)}` : null;
    const logo =
      choice.kind === 'emoji'
        ? 'emoji'
        : choice.kind === 'photo' && photoUrl
          ? 'photo'
          : (choice.kind === 'sleeper' || choice.kind === 'auto') && t.avatar
            ? 'sleeper'
            : 'initials';
    return {
      id: t.id,
      name: t.name,
      managerName: t.manager_name,
      avatar: t.avatar,
      logo,
      logoChoice: choice.kind,
      emoji: choice.kind === 'emoji' ? choice.emoji : null,
      photoUrl,
      color: teamColor(t.color) ? t.color : null,
      motto: t.motto || null,
      isCommissioner: t.is_commissioner === 1,
      isCoCommissioner: t.is_commissioner === 2,
      claimed: t.pin_hash != null || t.account_id != null,
      hasAccount: t.account_id != null,
      draftSlot: t.draft_slot,
      sleeperUserId: t.sleeper_user_id,
    };
  }

  async leagueDetail(id: string, myTeamId: number | null): Promise<LeagueDetail> {
    await this.settleTrades(id);
    const league = await this.catchUpDraft(await this.startIfScheduled(await this.league(id)));
    const [actor, weeks, teams] = await Promise.all([this.actor(id, myTeamId), this.weeks(league), this.teams(id)]);
    return {
      id: league.id,
      name: league.name,
      season: league.season,
      startWeek: league.start_week,
      maxTeams: league.max_teams,
      benchSlots: league.bench_slots,
      benchAuto: league.bench_auto === 1,
      rosterSize: rosterSize(league.bench_slots),
      scoring: this.scoring(league),
      scoringSource: league.scoring_source,
      sleeperLeagueId: league.sleeper_league_id,
      inviteCode: actor.teamId != null ? league.invite_code : null,
      allowFreeAgency: league.allow_free_agency === 1,
      draftStatus: league.draft_status,
      teams: teams.map((t) => this.toTeamSummary(t)),
      weeks,
      currentWeek: weeks.find((w) => !w.closed)?.week ?? null,
      lockMode: readLockMode(league.lock_mode),
      draftAt: league.draft_status === 'pre' ? league.draft_at : null,
      myTeamId: actor.teamId,
      isCommissioner: actor.isCommissioner,
      isHeadCommissioner: actor.isHeadCommissioner === true,
      waivers: await this.waiverSummary(league, weeks),
      tradeMode: readTradeMode(league.trade_mode),
      tradesWaiting: await this.tradesWaiting(league, actor),
      nextLeagueId: await this.nextLeagueId(league.id),
      previousLeagueId: league.previous_league_id,
    };
  }

  // ------------------------------------------------------------ league setup

  /** `accountId`: the creator's account, which then owns their team (no team PIN needed). */
  async createLeague(input: CreateLeagueInput, accountId: string | null = null): Promise<{ leagueId: string; teamId: number }> {
    if (!accountId && !input.team.pin) throw badRequest('Choose a PIN for your team, or sign in to your account first.');
    const preset = input.scoringPreset ?? DEFAULT_SCORING_PRESET;
    let scoring: ScoringSettings = SCORING_PRESETS[preset].settings;
    let scoringSource = `preset:${preset}`;
    let members: Awaited<ReturnType<SleeperClient['getLeaguePreview']>>['members'] = [];

    if (input.sleeperLeagueId) {
      const preview = await this.sleeper.getLeaguePreview(input.sleeperLeagueId);
      scoring = preview.scoring;
      scoringSource = `sleeper:${preview.leagueId}`;
      members = preview.members;
    }

    const maxTeams = clampTeams(input.maxTeams);
    const benchAuto = input.benchSlots == null;
    const benchSlots = benchAuto ? defaultBenchSlots(maxTeams) : input.benchSlots!;
    const id = randomId();
    const createdAt = this.now().toISOString();

    const importMembers = Boolean(input.sleeperLeagueId && input.importMembers && members.length > 0);
    const me = importMembers ? members.find((m) => m.userId === input.mySleeperUserId) : undefined;
    if (importMembers && !me) throw badRequest('Pick which Sleeper manager you are.');
    // Keep the creator plus as many other members as fit in the league.
    const others = importMembers ? members.filter((m) => m !== me).slice(0, maxTeams - 1) : [];
    const inviteCode = await this.uniqueInviteCode();

    const myTeamId = await this.db.tx(async (q) => {
      await q.query(
        `INSERT INTO leagues (id, name, season, start_week, max_teams, bench_slots, bench_auto, scoring_json,
           scoring_source, sleeper_league_id, invite_code, allow_free_agency, draft_status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pre', $13)`,
        [
          id,
          input.name.trim(),
          input.season,
          input.startWeek,
          maxTeams,
          benchSlots,
          benchAuto ? 1 : 0,
          JSON.stringify(scoring),
          scoringSource,
          input.sleeperLeagueId ?? null,
          inviteCode,
          input.allowFreeAgency ? 1 : 0,
          createdAt,
        ],
      );
      await this.seedWeekLocks(q, id, input.season, input.startWeek);

      const insertTeam = `INSERT INTO teams (league_id, name, manager_name, sleeper_user_id, avatar, pin_hash, is_commissioner, created_at, account_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`;
      const mine = await one<{ id: number }>(q, insertTeam, [
        id,
        input.team.name.trim(),
        input.team.managerName.trim(),
        me?.userId ?? null,
        me?.avatar ?? null,
        accountId ? null : hashPin(input.team.pin!),
        1,
        createdAt,
        accountId,
      ]);
      for (const m of others) {
        await q.query(insertTeam, [id, m.teamName ?? `Team ${m.displayName}`, m.displayName, m.userId, m.avatar, null, 0, createdAt, null]);
      }
      return mine!.id;
    });

    if (importMembers && input.importRosters) {
      await this.importSleeperRosters(id);
    }
    return { leagueId: id, teamId: myTeamId };
  }

  private async uniqueInviteCode(): Promise<string> {
    for (;;) {
      const code = randomCode(6);
      if (!(await one(this.db, 'SELECT 1 FROM leagues WHERE invite_code = $1', [code]))) return code;
    }
  }

  private async seedWeekLocks(q: Queryable, leagueId: string, season: number, startWeek: number): Promise<void> {
    for (const week of leagueWeeks(startWeek)) {
      await q.query('INSERT INTO week_locks (league_id, week, lock_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [
        leagueId,
        week,
        defaultLockTime(season, week).toISOString(),
      ]);
    }
  }

  async updateSettings(
    leagueId: string,
    actor: Actor,
    patch: {
      name?: string;
      startWeek?: number;
      maxTeams?: number;
      benchSlots?: number | null;
      allowFreeAgency?: boolean;
      waivers?: Partial<WaiverSettings>;
      lockMode?: LockMode;
      tradeMode?: TradeMode;
    },
  ): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    const [rosterCount, teams, weeks] = await Promise.all([this.rosterCount(leagueId), this.teams(leagueId), this.weeks(league)]);
    const preDraft = league.draft_status === 'pre' && rosterCount === 0;
    const teamCount = teams.length;

    const next = { ...league };
    if (patch.name !== undefined) next.name = patch.name.trim();
    if (patch.allowFreeAgency !== undefined) next.allow_free_agency = patch.allowFreeAgency ? 1 : 0;
    if (patch.lockMode !== undefined) next.lock_mode = patch.lockMode;
    if (patch.tradeMode !== undefined) next.trade_mode = patch.tradeMode;
    if (patch.waivers) {
      const merged = { ...this.waiverSettings(league), ...patch.waivers };
      if (merged.dayStartHour >= merged.dayEndHour) throw badRequest('The waiver clock has to start before it stops each day.');
      next.waiver_json = JSON.stringify(readWaiverSettings(merged));
    }
    if (patch.startWeek !== undefined && patch.startWeek !== league.start_week) {
      if (weeks.some((w) => w.locked)) throw conflict('The start week can’t change once a week has locked.');
      next.start_week = patch.startWeek;
    }
    if (patch.maxTeams !== undefined && patch.maxTeams !== league.max_teams) {
      if (!preDraft) throw conflict('League size can’t change after the draft starts.');
      const size = clampTeams(patch.maxTeams);
      if (size < teamCount) throw conflict(`There are already ${teamCount} teams.`);
      next.max_teams = size;
    }
    if (patch.benchSlots !== undefined) {
      const auto = patch.benchSlots == null;
      const slots = auto ? defaultBenchSlots(next.max_teams) : patch.benchSlots!;
      if (slots !== league.bench_slots && !preDraft) throw conflict('Bench size can’t change after the draft starts.');
      next.bench_slots = slots;
      next.bench_auto = auto ? 1 : 0;
    } else if (next.bench_auto === 1 && preDraft) {
      next.bench_slots = defaultBenchSlots(next.max_teams);
    }

    await this.db.tx(async (q) => {
      await q.query(
        `UPDATE leagues SET name = $1, start_week = $2, max_teams = $3, bench_slots = $4, bench_auto = $5, allow_free_agency = $6,
           waiver_json = $7, lock_mode = $8, trade_mode = $9
         WHERE id = $10`,
        [
          next.name, next.start_week, next.max_teams, next.bench_slots, next.bench_auto, next.allow_free_agency, next.waiver_json,
          next.lock_mode, next.trade_mode, leagueId,
        ],
      );
      if (next.start_week !== league.start_week) await this.seedWeekLocks(q, leagueId, league.season, next.start_week);
    });
  }

  async setLockTimes(leagueId: string, actor: Actor, locks: { week: number; lockAt: string | null }[]): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    const valid = new Set(leagueWeeks(league.start_week));
    for (const { week, lockAt } of locks) {
      if (!valid.has(week)) throw badRequest(`${weekLabel(week)} is not part of this league.`);
      if (lockAt != null && Number.isNaN(Date.parse(lockAt))) throw badRequest(`Invalid lock time for ${weekLabel(week)}.`);
    }
    const players = await this.playersOrEmpty();
    // Snapshot lineups for weeks that are locked now, before any lock moves.
    await this.snapshotLockedWeeks(league, players);
    await this.db.tx(async (q) => {
      for (const { week, lockAt } of locks) {
        await q.query(
          `INSERT INTO week_locks (league_id, week, lock_at) VALUES ($1, $2, $3)
           ON CONFLICT (league_id, week) DO UPDATE SET lock_at = excluded.lock_at`,
          [leagueId, week, lockAt == null ? null : new Date(lockAt).toISOString()],
        );
      }
    });
    await this.snapshotLockedWeeks(league, players);
  }

  async syncScoringFromSleeper(leagueId: string, actor: Actor, sleeperLeagueId?: string): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    const sid = sleeperLeagueId ?? league.sleeper_league_id;
    if (!sid) throw badRequest('This league isn’t linked to a Sleeper league.');
    const preview = await this.sleeper.getLeaguePreview(sid);
    await this.db.query('UPDATE leagues SET scoring_json = $1, scoring_source = $2, sleeper_league_id = $3 WHERE id = $4', [
      JSON.stringify(preview.scoring),
      `sleeper:${preview.leagueId}`,
      preview.leagueId,
      leagueId,
    ]);
  }

  async setScoringPreset(leagueId: string, actor: Actor, preset: ScoringPreset): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    await this.league(leagueId);
    await this.db.query('UPDATE leagues SET scoring_json = $1, scoring_source = $2 WHERE id = $3', [
      JSON.stringify(SCORING_PRESETS[preset].settings),
      `preset:${preset}`,
      leagueId,
    ]);
  }

  // ------------------------------------------------------------------ teams

  async joinInfo(code: string) {
    const league = await this.leagueByInvite(code);
    const teams = await this.teams(league.id);
    return {
      league: {
        id: league.id,
        name: league.name,
        season: league.season,
        startWeek: league.start_week,
        maxTeams: league.max_teams,
        draftStatus: league.draft_status,
      },
      teams: teams.map((t) => this.toTeamSummary(t)),
      openSpots: league.draft_status === 'pre' ? Math.max(0, league.max_teams - teams.length) : 0,
    };
  }

  /**
   * Claim a team, or add a new one, in the league with this invite code. With `accountId` the team
   * joins that account; otherwise it gets a team PIN.
   */
  async join(
    code: string,
    input: { claimTeamId?: number | null; teamName?: string; managerName?: string; pin?: string },
    accountId: string | null = null,
  ): Promise<{ leagueId: string; teamId: number }> {
    const league = await this.leagueByInvite(code);
    if (!accountId && !input.pin) throw badRequest('Choose a PIN for your team, or sign in to your account first.');
    if (accountId) {
      const mine = await one<{ name: string }>(this.db, 'SELECT name FROM teams WHERE league_id = $1 AND account_id = $2', [
        league.id,
        accountId,
      ]);
      if (mine) throw conflict(`Your account already has a team in this league: ${mine.name}.`);
    }
    const pinHash = accountId ? null : hashPin(input.pin!);
    const taken = 'That team has already been claimed. Sign in to it instead.';
    try {
      if (input.claimTeamId != null) {
        const team = await this.team(league.id, input.claimTeamId);
        if (team.pin_hash || team.account_id) throw conflict(taken);
        // Only claim if still unclaimed (guards against two people claiming at once).
        const claimed = await this.db.query(
          `UPDATE teams SET pin_hash = $1, account_id = $2, name = $3, manager_name = $4
           WHERE id = $5 AND pin_hash IS NULL AND account_id IS NULL RETURNING id`,
          [pinHash, accountId, input.teamName?.trim() || team.name, input.managerName?.trim() || team.manager_name, team.id],
        );
        if (claimed.length === 0) throw conflict(taken);
        return { leagueId: league.id, teamId: team.id };
      }
      if (!input.teamName?.trim() || !input.managerName?.trim()) throw badRequest('Team name and your name are required.');
      if (league.draft_status !== 'pre') throw conflict('The draft has started; ask the commissioner to add you.');
      const teamId = await this.db.tx(async (q) => {
        // Lock the league row so two joins can't both take the last spot.
        await q.query('SELECT id FROM leagues WHERE id = $1 FOR UPDATE', [league.id]);
        const count = await one<{ n: number }>(q, 'SELECT COUNT(*)::int AS n FROM teams WHERE league_id = $1', [league.id]);
        if ((count?.n ?? 0) >= league.max_teams) throw conflict(`This league is full (${league.max_teams} teams).`);
        const row = await one<{ id: number }>(
          q,
          `INSERT INTO teams (league_id, name, manager_name, pin_hash, account_id, is_commissioner, created_at)
           VALUES ($1, $2, $3, $4, $5, 0, $6) RETURNING id`,
          [league.id, input.teamName!.trim(), input.managerName!.trim(), pinHash, accountId, nowIso()],
        );
        return row!.id;
      });
      return { leagueId: league.id, teamId };
    } catch (err) {
      // The same account joining twice at once: the second hits the one-team-per-account index.
      if (isUniqueViolation(err)) throw conflict('Your account already has a team in this league.');
      throw err;
    }
  }

  /** Teams linked to a Sleeper user, newest league first: how a manager finds their leagues on a new device. */
  async leaguesForSleeperUser(username: string) {
    const user = await this.sleeper.getUser(username);
    if (!user) throw notFound('No Sleeper user goes by that name.');
    const rows = await this.db.query<TeamRow & { league_name: string; league_season: number; league_start_week: number }>(
      `SELECT t.*, l.name AS league_name, l.season AS league_season, l.start_week AS league_start_week
       FROM teams t JOIN leagues l ON l.id = t.league_id
       WHERE t.sleeper_user_id = $1
       ORDER BY l.created_at DESC, t.id`,
      [user.user_id],
    );
    return {
      sleeperName: user.display_name || user.username,
      leagues: rows.map((r) => ({
        id: r.league_id,
        name: r.league_name,
        season: r.league_season,
        startWeek: r.league_start_week,
        team: this.toTeamSummary(r),
      })),
    };
  }

  async checkPin(leagueId: string, teamId: number, pin: string): Promise<boolean> {
    const team = await this.team(leagueId, teamId);
    if (!team.pin_hash && team.account_id) throw conflict(ACCOUNT_TEAM_MESSAGE);
    if (!team.pin_hash) throw conflict('That team hasn’t been claimed yet. Use the league invite link to claim it.');
    return verifyPin(pin, team.pin_hash);
  }

  async updateTeam(
    leagueId: string,
    actor: Actor,
    teamId: number,
    patch: { name?: string; managerName?: string; pin?: string; logo?: LogoChoice; color?: string | null; motto?: string | null },
  ): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    const team = await this.team(leagueId, teamId);
    if (patch.color != null && !teamColor(patch.color)) throw badRequest('Pick one of the team colors.');
    if (patch.logo?.kind === 'emoji' && !isEmoji(patch.logo.emoji)) throw badRequest('Pick a single emoji for the logo.');
    if (patch.logo?.kind === 'photo' && !team.photo_at) throw badRequest('Upload a photo first.');
    if (patch.pin && team.account_id) throw badRequest('This team signs in with its owner’s account. Change the PIN on the account page.');
    const motto = patch.motto === undefined ? team.motto : patch.motto?.trim() || null;
    await this.db.query(
      'UPDATE teams SET name = $1, manager_name = $2, pin_hash = $3, logo = $4, color = $5, motto = $6 WHERE id = $7',
      [
        patch.name?.trim() || team.name,
        patch.managerName?.trim() || team.manager_name,
        patch.pin ? hashPin(patch.pin) : team.pin_hash,
        patch.logo ? writeLogo(patch.logo) : team.logo,
        patch.color === undefined ? team.color : patch.color,
        motto,
        teamId,
      ],
    );
  }

  /**
   * Store a team's photo (a JPEG, PNG or WebP data URL, already resized on the phone) and make
   * it the team's logo.
   */
  async setTeamPhoto(leagueId: string, actor: Actor, teamId: number, dataUrl: string): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    await this.team(leagueId, teamId);
    const image = decodeImage(dataUrl);
    if (!image) throw badRequest('That photo couldn’t be read. Try a JPEG or PNG.');
    if (image.bytes.length > MAX_PHOTO_BYTES) throw badRequest('That photo is too large.');
    const at = this.now().toISOString();
    await this.db.tx(async (q) => {
      await q.query(
        `INSERT INTO team_photos (team_id, mime, data, updated_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (team_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
        [teamId, image.mime, image.bytes.toString('base64'), at],
      );
      await q.query("UPDATE teams SET photo_at = $1, logo = 'photo' WHERE id = $2", [at, teamId]);
    });
  }

  async removeTeamPhoto(leagueId: string, actor: Actor, teamId: number): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    const team = await this.team(leagueId, teamId);
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM team_photos WHERE team_id = $1', [teamId]);
      await q.query('UPDATE teams SET photo_at = NULL, logo = $1 WHERE id = $2', [team.logo === 'photo' ? null : team.logo, teamId]);
    });
  }

  async teamPhoto(leagueId: string, teamId: number): Promise<{ mime: string; bytes: Buffer }> {
    await this.team(leagueId, teamId);
    const row = await one<{ mime: string; data: string }>(this.db, 'SELECT mime, data FROM team_photos WHERE team_id = $1', [teamId]);
    if (!row) throw notFound('No photo.');
    return { mime: row.mime, bytes: Buffer.from(row.data, 'base64') };
  }

  /**
   * Commissioner: unlink a team from its manager (their account or team PIN) and sign it out
   * everywhere, so the manager can claim it again from the invite link.
   */
  /**
   * The commissioner puts a team in a member's account (by their username): it's theirs at once,
   * any team PIN is retired and whoever was signed in to it with that PIN is signed out.
   */
  async assignTeam(leagueId: string, actor: Actor, teamId: number, account: { id: string; username: string }): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const team = await this.team(leagueId, teamId);
    if (team.account_id === account.id) return;
    if (team.is_commissioner === 1) throw conflict('The commissioner’s own team stays with the commissioner.');
    const other = await one<{ name: string }>(this.db, 'SELECT name FROM teams WHERE league_id = $1 AND account_id = $2', [
      leagueId,
      account.id,
    ]);
    if (other) throw conflict(`${account.username} already has ${other.name} in this league. Unlink that team first.`);
    try {
      await this.db.tx(async (q) => {
        await q.query(
          `UPDATE teams SET account_id = $1, pin_hash = NULL, is_commissioner = 0,
             manager_name = CASE WHEN manager_name IN ('Practice', 'TBD') THEN $2 ELSE manager_name END
           WHERE id = $3`,
          [account.id, account.username, teamId],
        );
        await q.query('DELETE FROM session_teams WHERE team_id = $1', [teamId]);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(`${account.username} already has a team in this league.`);
      throw err;
    }
  }

  async releaseTeam(leagueId: string, actor: Actor, teamId: number): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const team = await this.team(leagueId, teamId);
    if (team.is_commissioner === 1) throw conflict('The commissioner’s team can’t be released.');
    await this.db.tx(async (q) => {
      // A co-commissioner's role goes with the manager, not the team.
      await q.query('UPDATE teams SET pin_hash = NULL, account_id = NULL, is_commissioner = 0 WHERE id = $1', [teamId]);
      await q.query('DELETE FROM session_teams WHERE team_id = $1', [teamId]);
    });
  }

  /**
   * Commissioner, before the draft: add teams nobody has claimed yet (a manager who isn't on the
   * app, or practice teams for a test draft). `fill` adds practice teams to every open spot. A
   * real manager can later claim any of them from the invite link (This is me).
   */
  async addTeams(
    leagueId: string,
    actor: Actor,
    input: { name?: string; managerName?: string; fill?: boolean },
  ): Promise<number[]> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (league.draft_status !== 'pre') throw conflict('Teams can only be added before the draft starts.');
    return this.db.tx(async (q) => {
      await q.query('SELECT id FROM leagues WHERE id = $1 FOR UPDATE', [leagueId]);
      const existing = await this.teams(leagueId, q);
      const open = league.max_teams - existing.length;
      if (open <= 0) throw conflict(`This league is full (${league.max_teams} teams).`);
      const names = new Set(existing.map((t) => t.name.toLowerCase()));
      const wanted: { name: string; manager: string }[] = [];
      if (input.fill) {
        for (const name of PRACTICE_TEAMS) {
          if (wanted.length >= open) break;
          if (!names.has(name.toLowerCase())) wanted.push({ name, manager: 'Practice' });
        }
        for (let n = 2; wanted.length < open; n++) {
          const name = `Practice Team ${n}`;
          if (!names.has(name.toLowerCase())) wanted.push({ name, manager: 'Practice' });
        }
      } else {
        const name = input.name?.trim();
        if (!name) throw badRequest('Team name is required.');
        wanted.push({ name, manager: input.managerName?.trim() || 'TBD' });
      }
      const ids: number[] = [];
      for (const t of wanted) {
        const row = await one<{ id: number }>(
          q,
          `INSERT INTO teams (league_id, name, manager_name, is_commissioner, created_at) VALUES ($1, $2, $3, 0, $4) RETURNING id`,
          [leagueId, t.name, t.manager, nowIso()],
        );
        ids.push(row!.id);
      }
      return ids;
    });
  }

  /** The commissioner makes another manager a co-commissioner (same powers, except this one), or takes it back. */
  async setCoCommissioner(leagueId: string, actor: Actor, teamId: number, on: boolean): Promise<void> {
    if (!actor.isHeadCommissioner) throw forbidden('Only the commissioner can name co-commissioners.');
    const team = await this.team(leagueId, teamId);
    if (team.is_commissioner === 1) throw conflict('That’s the commissioner’s team.');
    if (on && !team.pin_hash && !team.account_id) throw conflict('That team doesn’t have a manager yet.');
    await this.db.query('UPDATE teams SET is_commissioner = $1 WHERE id = $2', [on ? 2 : 0, teamId]);
  }

  async removeTeam(leagueId: string, actor: Actor, teamId: number): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    const team = await this.team(leagueId, teamId);
    if (team.is_commissioner === 1) throw conflict('The commissioner’s team can’t be removed.');
    if (league.draft_status !== 'pre') throw conflict('Teams can’t be removed after the draft starts.');
    await this.db.query('DELETE FROM teams WHERE id = $1', [teamId]);
  }

  private requireOwnerOrCommish(actor: Actor, teamId: number): void {
    if (actor.teamId == null) throw forbidden('Sign in to your team first.');
    if (actor.teamId !== teamId && !actor.isCommissioner) throw forbidden('That’s not your team.');
  }

  // ---------------------------------------------------------------- rosters

  private async rosterCount(leagueId: string, q: Queryable = this.db): Promise<number> {
    const row = await one<{ n: number }>(q, 'SELECT COUNT(*)::int AS n FROM roster_players WHERE league_id = $1', [leagueId]);
    return row?.n ?? 0;
  }

  /** Every team's roster in the league, in the order players were acquired. */
  private async leagueRosters(leagueId: string, q: Queryable = this.db): Promise<Map<number, RosterRow[]>> {
    const rows = await q.query<RosterRow>(
      'SELECT team_id, player_id, acquired_via FROM roster_players WHERE league_id = $1 ORDER BY acquired_at, seq',
      [leagueId],
    );
    const out = new Map<number, RosterRow[]>();
    for (const r of rows) {
      if (!out.has(r.team_id)) out.set(r.team_id, []);
      out.get(r.team_id)!.push(r);
    }
    return out;
  }

  private async teamRoster(teamId: number, q: Queryable = this.db): Promise<RosterRow[]> {
    return q.query<RosterRow>(
      'SELECT team_id, player_id, acquired_via FROM roster_players WHERE team_id = $1 ORDER BY acquired_at, seq',
      [teamId],
    );
  }

  private toEntries(rows: RosterRow[], players: Map<string, PlayerInfo>): RosterEntry[] {
    return rows.map(({ player_id }) => {
      const p = players.get(player_id);
      // If player data is unavailable, don't knock saved starters out of their slots.
      return { playerId: player_id, positions: p?.positions ?? POSITIONS, rank: p?.rank ?? null };
    });
  }

  /** Commissioner: copy each linked team's players from the Sleeper league. */
  async importSleeperRosters(leagueId: string): Promise<{ imported: number; skipped: string[] }> {
    const league = await this.league(leagueId);
    if (!league.sleeper_league_id) throw badRequest('This league isn’t linked to a Sleeper league.');
    if (league.draft_status === 'drafting') throw conflict('A draft is in progress.');
    const [preview, players, teams] = await Promise.all([
      this.sleeper.getLeaguePreview(league.sleeper_league_id),
      this.sleeper.getPlayers(),
      this.teams(leagueId),
    ]);
    const max = rosterSize(league.bench_slots);
    const skipped: string[] = [];
    let imported = 0;
    await this.snapshotLockedWeeks(league, players);
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM roster_players WHERE league_id = $1', [leagueId]);
      for (const team of teams) {
        const member = preview.members.find((m) => m.userId === team.sleeper_user_id);
        if (!member) continue;
        const eligible = member.rosterPlayerIds
          .map((id) => players.get(id))
          .filter((p): p is PlayerInfo => p != null)
          .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
        for (const [i, p] of eligible.entries()) {
          if (i >= max) {
            skipped.push(`${p.name} (${team.name}: roster full)`);
            continue;
          }
          await q.query(
            `INSERT INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at)
             VALUES ($1, $2, $3, 'sleeper', $4) ON CONFLICT DO NOTHING`,
            [leagueId, team.id, p.id, nowIso()],
          );
          imported++;
        }
      }
      await q.query(`UPDATE leagues SET draft_status = 'complete' WHERE id = $1`, [leagueId]);
    });
    return { imported, skipped };
  }

  // ---------------------------------------------------------------- lineups

  /** Saved lineups for every team in the league: team → week → slots. */
  private async leagueLineups(leagueId: string, q: Queryable = this.db): Promise<Map<number, SavedLineups>> {
    const rows = await q.query<{ team_id: number; week: number; slots_json: string }>(
      `SELECT l.team_id, l.week, l.slots_json FROM lineups l JOIN teams t ON t.id = l.team_id WHERE t.league_id = $1`,
      [leagueId],
    );
    const out = new Map<number, SavedLineups>();
    for (const r of rows) {
      if (!out.has(r.team_id)) out.set(r.team_id, new Map());
      out.get(r.team_id)!.set(r.week, JSON.parse(r.slots_json) as LineupSlots);
    }
    return out;
  }

  /**
   * The lineup that counts for each league week: a saved lineup for that week,
   * else the latest earlier saved lineup (minus players no longer on the roster),
   * else an automatic lineup from the roster. Locked weeks use the saved copy as-is.
   */
  private effectiveLineups(
    weeks: WeekInfo[],
    roster: RosterEntry[],
    saved: SavedLineups,
  ): Map<number, { slots: LineupSlots; explicit: boolean }> {
    const out = new Map<number, { slots: LineupSlots; explicit: boolean }>();
    for (const w of weeks) {
      const own = saved.get(w.week);
      if (own) {
        out.set(w.week, { slots: w.locked ? own : sanitizeLineup(own, roster), explicit: true });
        continue;
      }
      const earlier = [...saved.keys()].filter((k) => k < w.week).sort((a, b) => b - a)[0];
      const slots = earlier != null ? sanitizeLineup(saved.get(earlier), roster) : fillLineup([], roster);
      out.set(w.week, { slots, explicit: false });
    }
    return out;
  }

  /**
   * Freeze lineups for locked weeks so later roster moves don't rewrite history.
   * Returns every team's saved lineups, including any just written.
   */
  async snapshotLockedWeeks(
    league: LeagueRow,
    players: Map<string, PlayerInfo>,
    weeks?: WeekInfo[],
  ): Promise<{ lineups: Map<number, SavedLineups>; rosters: Map<number, RosterRow[]>; teams: TeamRow[]; weeks: WeekInfo[] }> {
    const [w, teams, rosters, lineups] = await Promise.all([
      weeks ?? this.weeks(league),
      this.teams(league.id),
      this.leagueRosters(league.id),
      this.leagueLineups(league.id),
    ]);
    const locked = w.filter((x) => x.locked);
    // Without player data an automatic lineup would be arbitrary, so wait.
    if (locked.length === 0 || players.size === 0) return { lineups, rosters, teams, weeks: w };

    const inserts: [number, number, string][] = [];
    for (const team of teams) {
      const saved = lineups.get(team.id) ?? new Map<number, LineupSlots>();
      if (locked.every((x) => saved.has(x.week))) continue;
      const effective = this.effectiveLineups(w, this.toEntries(rosters.get(team.id) ?? [], players), saved);
      for (const x of locked) {
        if (saved.has(x.week)) continue;
        const slots = effective.get(x.week)!.slots;
        saved.set(x.week, slots);
        inserts.push([team.id, x.week, JSON.stringify(slots)]);
      }
      lineups.set(team.id, saved);
    }
    if (inserts.length) {
      await this.db.tx(async (q) => {
        for (const [teamId, week, json] of inserts) {
          await q.query(
            'INSERT INTO lineups (team_id, week, slots_json, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
            [teamId, week, json, nowIso()],
          );
        }
      });
    }
    return { lineups, rosters, teams, weeks: w };
  }

  players(): Promise<Map<string, PlayerInfo>> {
    return this.sleeper.getPlayers();
  }

  private playersOrEmpty(): Promise<Map<string, PlayerInfo>> {
    return this.players().catch(() => new Map<string, PlayerInfo>());
  }

  async setLineup(leagueId: string, actor: Actor, teamId: number, week: number, slots: LineupSlots): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    const league = await this.league(leagueId);
    await this.team(leagueId, teamId);
    const { weeks, games } = await this.weeksWithGames(league);
    const info = weeks.find((w) => w.week === week);
    if (!info) throw badRequest(`${weekLabel(week)} is not part of this league.`);
    if (info.closed) throw conflict(`${info.label} lineups are locked.`);
    const players = await this.players();
    const roster = this.toEntries(await this.teamRoster(teamId), players);
    // Game-time locks: players whose games have started stay where they are.
    const isLocked = this.lockFor(league, info, games.get(week) ?? null, players);
    const { lineups } = await this.snapshotLockedWeeks(league, players, weeks);
    const current = this.effectiveLineups(weeks, roster, lineups.get(teamId) ?? new Map()).get(week)!.slots;
    // A starter who already played this week keeps his spot even if he has since been dropped.
    const onRoster = new Set(roster.map((r) => r.playerId));
    const played = current
      .filter((id): id is string => id != null && !onRoster.has(id) && isLocked(id))
      .map((id) => ({ playerId: id, positions: players.get(id)?.positions ?? POSITIONS, rank: null }));
    const errors = validateLineup(slots, [...roster, ...played]);
    if (errors.length) throw badRequest(errors.join(' '));
    const problem = lockedMoveProblem(current, slots, isLocked, (id) => players.get(id)?.name ?? 'That player');
    if (problem) throw conflict(problem);
    await this.db.query(
      `INSERT INTO lineups (team_id, week, slots_json, updated_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (team_id, week) DO UPDATE SET slots_json = excluded.slots_json, updated_at = excluded.updated_at`,
      [teamId, week, JSON.stringify(slots), nowIso()],
    );
  }

  // ------------------------------------------------------------------ draft

  /** Last time this instance saved each team's presence, so polling doesn't write every few seconds. */
  private presenceSaved = new Map<string, number>();

  /** A manager has the draft room open: remember it for a little while. */
  async markDraftPresence(leagueId: string, teamId: number): Promise<void> {
    const key = `${leagueId}:${teamId}`;
    const now = this.now().getTime();
    if (now - (this.presenceSaved.get(key) ?? 0) < PRESENCE_SAVE_MS) return;
    this.presenceSaved.set(key, now);
    await this.db.query(
      `INSERT INTO draft_presence (league_id, team_id, seen_at) VALUES ($1, $2, $3)
       ON CONFLICT (league_id, team_id) DO UPDATE SET seen_at = EXCLUDED.seen_at`,
      [leagueId, teamId, new Date(now).toISOString()],
    );
  }

  /** Teams seen in the draft room in the last little while. */
  async draftPresent(leagueId: string): Promise<number[]> {
    const since = new Date(this.now().getTime() - PRESENCE_TTL_MS).toISOString();
    const rows = await this.db.query<{ team_id: number }>(
      'SELECT team_id FROM draft_presence WHERE league_id = $1 AND seen_at >= $2 ORDER BY team_id',
      [leagueId, since],
    );
    return rows.map((r) => r.team_id);
  }

  async draftState(leagueId: string): Promise<DraftState> {
    const league = await this.catchUpDraft(await this.startIfScheduled(await this.league(leagueId)));
    const rounds = rosterSize(league.bench_slots);
    const [teams, picks, all] = await Promise.all([
      this.teams(leagueId),
      this.db.query<{ pick_no: number; team_id: number; player_id: string; made_at: string; auto: number }>(
        'SELECT pick_no, team_id, player_id, made_at, auto FROM draft_picks WHERE league_id = $1 ORDER BY pick_no',
        [leagueId],
      ),
      this.playersOrEmpty(),
    ]);
    const present = await this.draftPresent(leagueId);
    const order = teams.map((t) => t.id);
    const slots = snakeOrder(order, rounds);
    const next = league.draft_status === 'drafting' ? slots[picks.length] : undefined;
    const paused = league.draft_status === 'drafting' && league.draft_paused_at != null;
    const left = next ? this.clockLeftMs(league) : null;
    const window = this.draftWindow(league);
    const nowMs = this.now().getTime();
    const overnight = window != null && !clockRunning(nowMs, window);
    const players: Record<string, PlayerInfo> = {};
    for (const p of picks) {
      const info = all.get(p.player_id);
      if (info) players[p.player_id] = info;
    }
    return {
      status: league.draft_status,
      rounds,
      order,
      picks: picks.map((p) => ({
        pickNo: p.pick_no,
        round: Math.ceil(p.pick_no / Math.max(order.length, 1)),
        teamId: p.team_id,
        playerId: p.player_id,
        madeAt: p.made_at,
        auto: p.auto === 1,
      })),
      onClock: next ? { pickNo: next.pickNo, round: next.round, teamId: next.teamId } : null,
      players,
      pickSeconds: league.pick_seconds,
      paused,
      clockLeftMs: left,
      scheduledAt: league.draft_status === 'pre' ? league.draft_at : null,
      clockWindow: window,
      clockRunning: left != null && !paused && !overnight,
      clockResumesAt: left != null && !paused && overnight ? new Date(nextRunning(nowMs, window!)).toISOString() : null,
      pickDueAt: left != null && !paused ? new Date(window ? addClockTime(nowMs, left, window) : nowMs + left).toISOString() : null,
      present,
    };
  }

  /** The overnight pause for a slow draft (a clock of an hour or more), or null. */
  private draftWindow(league: LeagueRow): DraftWindow | null {
    if (league.pick_seconds == null || league.pick_seconds < SLOW_DRAFT_SECONDS || !league.draft_window_json) return null;
    try {
      return readDraftWindow(JSON.parse(league.draft_window_json));
    } catch {
      return null;
    }
  }

  /**
   * Time left on the current pick (frozen while paused, and overnight in a slow draft with
   * the overnight pause on), or null when there's no clock.
   */
  private clockLeftMs(league: LeagueRow): number | null {
    if (league.pick_seconds == null || league.pick_started_at == null) return null;
    const start = Date.parse(league.pick_started_at);
    const at = league.draft_paused_at != null ? Date.parse(league.draft_paused_at) : this.now().getTime();
    const window = this.draftWindow(league);
    const used = window ? clockTimeBetween(start, at, window) : at - start;
    return Math.max(0, league.pick_seconds * 1000 - used);
  }

  /**
   * A scheduled draft starts the first time anyone opens the league after its start time (there's
   * no background worker; the draft room checks every few seconds). If it can't start yet (fewer
   * than two teams), it tries again next time.
   */
  private async startIfScheduled(league: LeagueRow): Promise<LeagueRow> {
    if (league.draft_status !== 'pre' || !league.draft_at || Date.parse(league.draft_at) > this.now().getTime()) return league;
    try {
      await this.beginDraft(league);
    } catch {
      return league;
    }
    return this.league(league.id);
  }

  /**
   * The pick clock never stops for anyone leaving (only the commissioner's pause stops it). With
   * no background worker, picks whose time ran out while nobody had the app open are made the
   * next time anyone opens the league, in order, each next clock starting when the last one
   * ran out, so the draft ends up exactly where it would be had someone been watching.
   */
  private async catchUpDraft(league: LeagueRow): Promise<LeagueRow> {
    let current = league;
    for (let i = 0; i < 200 && this.clockExpired(current); i++) {
      const before = current.pick_started_at;
      await this.autopick(current);
      current = await this.league(league.id);
      if (current.pick_started_at === before && current.draft_status === 'drafting') break; // nothing could be picked
    }
    return current;
  }

  /** When the current pick's clock runs out (counting the overnight pause), or null. */
  private pickDeadline(league: LeagueRow): number | null {
    if (league.pick_seconds == null || league.pick_started_at == null) return null;
    const start = Date.parse(league.pick_started_at);
    const window = this.draftWindow(league);
    return window ? addClockTime(start, league.pick_seconds * 1000, window) : start + league.pick_seconds * 1000;
  }

  private clockExpired(league: LeagueRow): boolean {
    return league.draft_status === 'drafting' && league.draft_paused_at == null && this.clockLeftMs(league) === 0;
  }

  /**
   * Make the pick for a team whose clock ran out. There is no background worker on Vercel,
   * so this runs when anyone opens the league (see catchUpDraft). The league row is locked so
   * two requests can't both pick.
   */
  private async autopick(seen: LeagueRow): Promise<void> {
    try {
      const [players, weeks] = await Promise.all([this.players(), this.weeks(seen)]);
      const [proj, outlook] = await Promise.all([this.projectedPoints(seen, nextWeek(weeks), players), this.nflOutlook(seen)]);
      // Draft by total projected (per game × expected games left), like the draft room shows.
      const gamesLeft = outlook?.gamesLeft ?? null;
      const value = (p: PlayerInfo) => (proj.get(p.id) ?? 0) * (gamesLeft ? (p.team ? (gamesLeft[p.team] ?? 0) : 0) : 1);
      await this.db.tx(async (q) => {
        const league = await one<LeagueRow>(q, 'SELECT * FROM leagues WHERE id = $1 FOR UPDATE', [seen.id]);
        if (!league || !this.clockExpired(league)) return; // someone else just picked
        const teams = await this.teams(league.id, q);
        const picks = await q.query<{ team_id: number; player_id: string }>(
          'SELECT team_id, player_id FROM draft_picks WHERE league_id = $1 ORDER BY pick_no',
          [league.id],
        );
        const slots = snakeOrder(
          teams.map((t) => t.id),
          rosterSize(league.bench_slots),
        );
        const slot = slots[picks.length];
        if (!slot) return;
        const owned = new Set(
          (await q.query<{ player_id: string }>('SELECT player_id FROM roster_players WHERE league_id = $1', [league.id])).map(
            (r) => r.player_id,
          ),
        );
        const entry = (p: PlayerInfo): RosterEntry => ({ playerId: p.id, positions: p.positions, rank: p.rank });
        const roster = picks
          .filter((p) => p.team_id === slot.teamId)
          .map((p) => players.get(p.player_id))
          .filter((p): p is PlayerInfo => p != null)
          .map(entry);
        const byValue = (a: PlayerInfo, b: PlayerInfo) =>
          value(b) - value(a) || (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name);
        const pool = [...players.values()].filter(
          (p) => p.team && !owned.has(p.id) && p.positions.some((pos) => (POSITIONS as readonly string[]).includes(pos)),
        );
        // The manager's draft queue comes first: the top player on it who's still there.
        const queued = (
          await q.query<{ player_id: string }>('SELECT player_id FROM draft_queue WHERE team_id = $1 ORDER BY rank', [slot.teamId])
        )
          .map((r) => players.get(r.player_id))
          .find((p): p is PlayerInfo => p != null && !owned.has(p.id));
        const healthy = pool.filter((p) => !UNAVAILABLE.has(p.injury ?? ''));
        const candidates = (healthy.length ? healthy : pool).sort(byValue).map(entry);
        const choice = queued ? entry(queued) : chooseAutopick(roster, candidates);
        if (!choice) return;
        // The pick happens when the clock ran out, and the next team's clock starts then too.
        const at = new Date(Math.min(this.now().getTime(), this.pickDeadline(league) ?? this.now().getTime())).toISOString();
        await q.query('INSERT INTO draft_picks (league_id, pick_no, team_id, player_id, made_at, auto) VALUES ($1, $2, $3, $4, $5, 1)', [
          league.id,
          slot.pickNo,
          slot.teamId,
          choice.playerId,
          at,
        ]);
        await q.query(
          `INSERT INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at) VALUES ($1, $2, $3, 'draft', $4)`,
          [league.id, slot.teamId, choice.playerId, at],
        );
        if (slot.pickNo >= slots.length) {
          await q.query(`UPDATE leagues SET draft_status = 'complete', pick_started_at = NULL WHERE id = $1`, [league.id]);
        } else {
          await q.query('UPDATE leagues SET pick_started_at = $1 WHERE id = $2', [at, league.id]);
        }
      });
    } catch (err) {
      // Never fail a draft read over this; the next poll tries again.
      if (!isUniqueViolation(err)) console.warn('Autopick failed:', (err as Error).message);
    }
  }

  async setDraftOrder(leagueId: string, actor: Actor, order: number[] | 'random' | LastSeasonOrder): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (league.draft_status !== 'pre') throw conflict('The draft order is set once the draft starts.');
    const teams = await this.teams(leagueId);
    const ids = teams.map((t) => t.id);
    const next = order === 'random' ? shuffle(ids) : Array.isArray(order) ? order : await this.lastSeasonOrder(league, teams, order);
    if (next.length !== ids.length || new Set(next).size !== ids.length || !next.every((id) => ids.includes(id))) {
      throw badRequest('The draft order must list every team exactly once.');
    }
    await this.db.tx(async (q) => {
      for (const [i, id] of next.entries()) await q.query('UPDATE teams SET draft_slot = $1 WHERE id = $2', [i + 1, id]);
    });
  }

  /**
   * This league's teams in last season's final order (last place first, or the champion first).
   * Teams are matched to last season's by the "run it back" link, then by account, then by name;
   * new teams go at the end.
   */
  private async lastSeasonOrder(league: LeagueRow, teams: TeamRow[], order: LastSeasonOrder): Promise<number[]> {
    if (!league.previous_league_id) throw conflict('This league has no last season to go by.');
    const [scores, old] = await Promise.all([this.scores(league.previous_league_id), this.teams(league.previous_league_id)]);
    const totals = new Map(scores.standings.map((r) => [r.teamId, r.total]));
    const oldFor = (t: TeamRow) =>
      old.find((o) => o.id === t.previous_team_id) ??
      (t.account_id ? old.find((o) => o.account_id === t.account_id) : undefined) ??
      old.find((o) => o.name === t.name && o.manager_name === t.manager_name);
    const placed = teams.map((t) => ({ t, total: (() => { const o = oldFor(t); return o ? (totals.get(o.id) ?? 0) : null; })() }));
    const dir = order === 'loserFirst' ? 1 : -1;
    const known = placed.filter((x) => x.total != null).sort((a, b) => dir * (a.total! - b.total!) || a.t.id - b.t.id);
    const fresh = placed.filter((x) => x.total == null);
    return [...known, ...fresh].map((x) => x.t.id);
  }

  async startDraft(leagueId: string, actor: Actor): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    await this.beginDraft(await this.league(leagueId));
  }

  /** When the draft starts by itself (null = the commissioner starts it). */
  async scheduleDraft(leagueId: string, actor: Actor, at: string | null): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (league.draft_status !== 'pre') throw conflict('The draft has already started.');
    let iso: string | null = null;
    if (at != null) {
      const ms = Date.parse(at);
      const now = this.now().getTime();
      if (!Number.isFinite(ms)) throw badRequest('That draft time isn’t a valid date.');
      if (ms <= now) throw badRequest('Pick a draft time in the future.');
      if (ms > now + 366 * 86_400_000) throw badRequest('Pick a draft time within the next year.');
      if ((await this.rosterCount(leagueId)) > 0) throw conflict('Rosters were already imported, so there’s nothing to draft.');
      iso = new Date(ms).toISOString();
    }
    await this.db.query('UPDATE leagues SET draft_at = $1 WHERE id = $2', [iso, leagueId]);
  }

  private async beginDraft(league: LeagueRow): Promise<void> {
    const leagueId = league.id;
    if (league.draft_status !== 'pre') throw conflict('The draft has already started.');
    const teams = await this.teams(leagueId);
    if (teams.length < 2) throw conflict('You need at least two teams to draft.');
    if ((await this.rosterCount(leagueId)) > 0) throw conflict('Rosters were already imported, so there’s nothing to draft.');
    await this.db.tx(async (q) => {
      // Number the teams in their current order (teams without a slot go last).
      for (const [i, t] of teams.entries()) await q.query('UPDATE teams SET draft_slot = $1 WHERE id = $2', [i + 1, t.id]);
      // Bench size follows the real league size unless the commissioner fixed it.
      const bench = league.bench_auto === 1 ? defaultBenchSlots(teams.length) : league.bench_slots;
      const started = await q.query(
        `UPDATE leagues SET draft_status = 'drafting', bench_slots = $1, pick_started_at = $2, draft_paused_at = NULL, draft_at = NULL
         WHERE id = $3 AND draft_status = 'pre' RETURNING id`,
        [bench, this.now().toISOString(), leagueId],
      );
      if (started.length === 0) throw conflict('The draft has already started.');
    });
  }

  /**
   * Draft `playerId` for the team on the clock. `expectedPickNo` is the pick the manager was
   * looking at; if the clock ran out (or the commissioner picked) first, it's refused rather
   * than landing on the next team's pick.
   */
  async makePick(leagueId: string, actor: Actor, playerId: string, expectedPickNo?: number): Promise<void> {
    if (actor.teamId == null) throw forbidden('Sign in to your team first.');
    const league = await this.league(leagueId);
    if (league.draft_status !== 'drafting') throw conflict('The draft isn’t running.');
    const state = await this.draftState(leagueId);
    const clock = state.onClock;
    if (!clock) throw conflict('The draft is over.');
    if (expectedPickNo != null && clock.pickNo !== expectedPickNo) {
      throw conflict('That pick was already made (the clock may have run out). The board is up to date now.');
    }
    if (state.paused) throw conflict('The draft is paused.');
    if (clock.teamId !== actor.teamId && !actor.isCommissioner) throw forbidden('It’s not your pick.');
    const players = await this.players();
    if (!players.has(playerId)) throw badRequest('Unknown player.');
    const total = state.rounds * state.order.length;
    try {
      await this.db.tx(async (q) => {
        const at = this.now().toISOString();
        // The primary keys stop a pick slot or a player from being used twice, even if two picks race.
        await q.query('INSERT INTO draft_picks (league_id, pick_no, team_id, player_id, made_at) VALUES ($1, $2, $3, $4, $5)', [
          leagueId,
          clock.pickNo,
          clock.teamId,
          playerId,
          at,
        ]);
        await q.query(
          `INSERT INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at) VALUES ($1, $2, $3, 'draft', $4)`,
          [leagueId, clock.teamId, playerId, at],
        );
        if (clock.pickNo >= total) {
          await q.query(`UPDATE leagues SET draft_status = 'complete', pick_started_at = NULL WHERE id = $1`, [leagueId]);
        } else {
          await q.query('UPDATE leagues SET pick_started_at = $1 WHERE id = $2', [at, leagueId]);
        }
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('That pick was just made, or that player is already taken — refresh and try again.');
      throw err;
    }
  }

  /**
   * The draft report card. It's worked out the first time someone looks after the draft ends,
   * then kept, so grades don't drift as the season goes on.
   */
  async draftReport(leagueId: string): Promise<DraftReport> {
    const league = await this.league(leagueId);
    if (league.draft_status !== 'complete') throw conflict('The report card comes out when the draft is over.');
    const players = await this.playersOrEmpty();
    let core: DraftReportCore & { createdAt: string };
    if (league.draft_report_json) {
      core = JSON.parse(league.draft_report_json) as DraftReportCore & { createdAt: string };
    } else {
      const [teams, picks, weeks, outlook] = await Promise.all([
        this.teams(leagueId),
        this.db.query<{ pick_no: number; team_id: number; player_id: string }>(
          'SELECT pick_no, team_id, player_id FROM draft_picks WHERE league_id = $1 ORDER BY pick_no',
          [leagueId],
        ),
        this.weeks(league),
        this.nflOutlook(league),
      ]);
      const proj = await this.projectedPoints(league, nextWeek(weeks), players);
      const weeksLeft = weeks.filter((w) => !w.closed).length;
      const valueOf = (p: PlayerInfo | undefined) => {
        if (!p) return 0;
        const games = outlook?.gamesLeft && p.team ? (outlook.gamesLeft[p.team] ?? 0) : weeksLeft;
        // Without projections, fall back on the overall rank.
        const perGame = proj.size ? (proj.get(p.id) ?? 0) : Math.max(0, 300 - (p.rank ?? 300)) / 20;
        return perGame * games;
      };
      const reportPicks: ReportPick[] = picks.map((r) => {
        const p = players.get(r.player_id);
        return { pickNo: r.pick_no, teamId: r.team_id, playerId: r.player_id, positions: p?.positions ?? [], rank: p?.rank ?? null, value: valueOf(p) };
      });
      core = { ...draftReport(reportPicks, teams.map((t) => t.id)), createdAt: this.now().toISOString() };
      await this.db.query('UPDATE leagues SET draft_report_json = $1 WHERE id = $2 AND draft_status = $3', [
        JSON.stringify(core),
        leagueId,
        'complete',
      ]);
    }
    const ids = new Set([
      ...core.teams.flatMap((t) => [t.steal?.playerId, t.reach?.playerId]),
      core.steal?.playerId,
      core.reach?.playerId,
    ]);
    const used: Record<string, PlayerInfo> = {};
    for (const id of ids) if (id && players.has(id)) used[id] = players.get(id)!;
    return { ...core, players: used };
  }

  /**
   * The player pool for a mock draft: the best few hundred players with points per game and
   * games left, plus every NFL team's schedule and playoff odds. The mock itself runs in the
   * browser and saves nothing.
   */
  async mockPool(leagueId: string): Promise<MockPool> {
    const league = await this.league(leagueId);
    const [players, weeks, teams] = await Promise.all([this.players(), this.weeks(league), this.teams(leagueId)]);
    const open = weeks.filter((w) => !w.closed).map((w) => w.week);
    const fromWeek = open[0] ?? league.start_week;
    let outlooks: TeamOutlook[] = [];
    try {
      const core = await this.nflCore(league.season);
      outlooks = teamOutlooks(core.games, core.standings, fromWeek);
    } catch {
      outlooks = [];
    }
    if (!outlooks.length) {
      // No NFL schedule: everyone plays the regular weeks left and has even playoff odds.
      const nflTeams = [...new Set([...players.values()].map((p) => p.team).filter((t): t is string => !!t))];
      outlooks = nflTeams.map((team) => ({
        team,
        conference: 'AFC',
        seed: null,
        regularWeeks: open.filter((w) => w <= 18),
        playoffChance: 0.4,
        winChance: 0.5,
        playoffWeeks: open.filter((w) => w > 18),
      }));
    }
    const perGameOf = await this.perGameProjections(league, weeks, players);
    const games = new Map(outlooks.map((o) => [o.team, expectedGames(o)]));
    const all: MockPlayer[] = [];
    for (const p of players.values()) {
      if (!p.team || !p.positions.some((pos) => (POSITIONS as readonly string[]).includes(pos))) continue;
      const g = games.get(p.team) ?? 0;
      if (g <= 0) continue;
      const perGame = perGameOf(p);
      if (perGame <= 0) continue;
      all.push({ ...p, perGame: Math.round(perGame * 100) / 100, games: Math.round(g * 10) / 10 });
    }
    all.sort((a, b) => b.perGame * b.games - a.perGame * a.games || (a.rank ?? 1e9) - (b.rank ?? 1e9));
    const keep = new Set(all.slice(0, 260));
    const perPos = new Map<string, number>();
    for (const p of all) {
      const c = perPos.get(p.position) ?? 0;
      if (c < 24) keep.add(p);
      perPos.set(p.position, c + 1);
    }
    return {
      leagueName: league.name,
      season: league.season,
      weeks: open.length ? open : [fromWeek],
      players: all.filter((p) => keep.has(p)),
      outlooks,
      // Before the draft, the league's planned size; after it, the teams that drafted.
      ...(() => {
        const teamCount = clampTeams(league.draft_status === 'pre' ? Math.max(league.max_teams, teams.length) : teams.length);
        return { teamCount, benchSlots: league.bench_auto === 1 && league.draft_status === 'pre' ? defaultBenchSlots(teamCount) : league.bench_slots };
      })(),
    };
  }

  /**
   * Projected points per game for each player: next week's projection, or the week after's
   * when he has no game next week (a #1 seed's bye), or a guess from his overall rank.
   */
  private async perGameProjections(league: LeagueRow, weeks: WeekInfo[], players: Map<string, PlayerInfo>): Promise<(p: PlayerInfo) => number> {
    const next = nextWeek(weeks);
    const proj = await this.projectedPoints(league, next, players);
    const later = next != null && next < 22 ? await this.projectedPoints(league, next + 1, players) : new Map<string, number>();
    return (p) => proj.get(p.id) ?? later.get(p.id) ?? (p.rank != null ? Math.max(0, 300 - p.rank) / 20 : 0);
  }

  /**
   * Playoff paths: each team's points so far, what's likely still to come, the best case, title
   * odds, and its players lined up by their NFL team's next game; plus who's rooting for whom.
   */
  async paths(leagueId: string): Promise<PathsResponse> {
    const league = await this.league(leagueId);
    const [scores, players, weeks, rosterRows] = await Promise.all([
      this.scores(leagueId),
      this.playersOrEmpty(),
      this.weeks(league),
      this.db.query<{ team_id: number; player_id: string }>('SELECT team_id, player_id FROM roster_players WHERE league_id = $1', [leagueId]),
    ]);
    const remaining = weeks.filter((w) => !w.locked).map((w) => w.week);
    const currentWeek = weeks.find((w) => !w.closed)?.week ?? null;
    let core: NflCore | null = null;
    try {
      core = await this.nflCore(league.season);
    } catch {
      core = null;
    }
    const outlooks = core ? teamOutlooks(core.games, core.standings, remaining[0] ?? 99) : [];
    const outlookOf = new Map(outlooks.map((o) => [o.team, o]));
    const perGameOf = await this.perGameProjections(league, weeks, players);

    const pathPlayers = new Map<string, PathPlayer>();
    for (const r of rosterRows) {
      const p = players.get(r.player_id);
      if (!p) continue;
      const o = p.team ? outlookOf.get(p.team) : undefined;
      pathPlayers.set(p.id, {
        ...p,
        perGame: Math.round(perGameOf(p) * 10) / 10,
        games: o ? Math.round(expectedGames(o) * 10) / 10 : 0,
        maxGames: o ? maxGames(o) : 0,
      });
    }
    const rosters = new Map<number, string[]>();
    for (const r of rosterRows) rosters.set(r.team_id, [...(rosters.get(r.team_id) ?? []), r.player_id]);
    const standing = new Map(scores.standings.map((s) => [s.teamId, s]));
    const inputs = scores.standings.map((s) => ({ teamId: s.teamId, points: s.total, playerIds: rosters.get(s.teamId) ?? [] }));
    const odds = new Map(pathOdds(inputs, pathPlayers, outlooks, remaining).map((o) => [o.teamId, o]));

    // Each NFL team's next game (from the week under way on).
    const upcoming = (core?.games ?? [])
      .filter((g) => !isFinal(g) && currentWeek != null && g.week >= currentWeek)
      .sort((a, b) => a.week - b.week || (a.date ?? '').localeCompare(b.date ?? ''));
    const nextGame = new Map<string, NflGame>();
    for (const g of upcoming) {
      if (!nextGame.has(g.home)) nextGame.set(g.home, g);
      if (!nextGame.has(g.away)) nextGame.set(g.away, g);
    }
    const phase = core?.standings.phase ?? 'regular';
    const groupKey = (p: PathPlayer): Omit<PathsGroup, 'playerIds'> => {
      const o = p.team ? outlookOf.get(p.team) : undefined;
      const g = p.team ? nextGame.get(p.team) : undefined;
      if (!o || maxGames(o) === 0) return { kind: 'out', gameId: null, nflTeam: p.team };
      if (g && (g.week <= 18 || o.playoffWeeks.includes(g.week))) return { kind: 'game', gameId: g.id, nflTeam: null };
      if (phase === 'post' && o.seed === 1 && !o.playoffWeeks.includes(19) && remaining.includes(19)) return { kind: 'bye', gameId: null, nflTeam: p.team };
      return { kind: 'tbd', gameId: null, nflTeam: p.team };
    };

    const teams: PathsTeam[] = scores.standings.map((s) => {
      const ids = (rosters.get(s.teamId) ?? []).filter((id) => pathPlayers.has(id));
      const groups: PathsGroup[] = [];
      for (const id of ids) {
        const key = groupKey(pathPlayers.get(id)!);
        const found = groups.find((g) => g.kind === key.kind && g.gameId === key.gameId && g.nflTeam === key.nflTeam);
        if (found) found.playerIds.push(id);
        else groups.push({ ...key, playerIds: [id] });
      }
      const order = { game: 0, bye: 1, tbd: 2, out: 3 } as const;
      const gameIndex = (g: PathsGroup) => (g.gameId ? upcoming.findIndex((x) => x.id === g.gameId) : 0);
      groups.sort((a, b) => order[a.kind] - order[b.kind] || gameIndex(a) - gameIndex(b));
      for (const g of groups) g.playerIds.sort((a, b) => (pathPlayers.get(b)!.perGame ?? 0) - (pathPlayers.get(a)!.perGame ?? 0));
      const o = odds.get(s.teamId)!;
      return {
        teamId: s.teamId,
        rank: standing.get(s.teamId)?.rank ?? 0,
        points: s.total,
        mean: o.mean,
        low: o.low,
        high: o.high,
        ceiling: o.ceiling,
        titleOdds: o.titleOdds,
        alive: ids.filter((id) => pathPlayers.get(id)!.maxGames > 0).length,
        total: ids.length,
        groups,
      };
    });

    // The next slate: games in the earliest week still to be played, with who's rooting for whom.
    const slateWeek = upcoming[0]?.week;
    const sideTeams = (nfl: string) =>
      teams
        .map((t) => ({ teamId: t.teamId, playerIds: (rosters.get(t.teamId) ?? []).filter((id) => pathPlayers.get(id)?.team === nfl) }))
        .filter((x) => x.playerIds.length > 0);
    const games: PathsGame[] = upcoming
      .filter((g) => g.week === slateWeek)
      .map((g) => ({
        id: g.id,
        week: g.week,
        label: weekLabel(g.week),
        date: g.date,
        status: g.status,
        home: g.home,
        away: g.away,
        homeTeams: sideTeams(g.home),
        awayTeams: sideTeams(g.away),
      }));
    // Games further out that players are grouped under still need their details.
    for (const t of teams) {
      for (const grp of t.groups) {
        if (grp.gameId && !games.some((x) => x.id === grp.gameId)) {
          const g = upcoming.find((x) => x.id === grp.gameId)!;
          games.push({ id: g.id, week: g.week, label: weekLabel(g.week), date: g.date, status: g.status, home: g.home, away: g.away, homeTeams: sideTeams(g.home), awayTeams: sideTeams(g.away) });
        }
      }
    }

    const nfl: PathsResponse['nfl'] = {};
    for (const o of outlooks) {
      nfl[o.team] = { seed: o.seed, conference: o.conference, playoffChance: o.playoffChance, games: Math.round(expectedGames(o) * 10) / 10, maxGames: maxGames(o) };
    }
    return {
      phase,
      weeks: remaining,
      teams,
      games,
      players: Object.fromEntries(pathPlayers),
      nfl,
      updatedAt: nowIso(),
    };
  }

  /** A manager's draft queue, best first, without players who are already taken. */
  async draftQueue(leagueId: string, teamId: number): Promise<DraftQueue> {
    await this.team(leagueId, teamId);
    const [rows, owned, players] = await Promise.all([
      this.db.query<{ player_id: string }>('SELECT player_id FROM draft_queue WHERE team_id = $1 ORDER BY rank', [teamId]),
      this.db.query<{ player_id: string }>('SELECT player_id FROM roster_players WHERE league_id = $1', [leagueId]),
      this.playersOrEmpty(),
    ]);
    const taken = new Set(owned.map((r) => r.player_id));
    const ids = rows.map((r) => r.player_id).filter((id) => !taken.has(id) && players.has(id));
    return { playerIds: ids, players: Object.fromEntries(ids.map((id) => [id, players.get(id)!])) };
  }

  async setDraftQueue(leagueId: string, actor: Actor, teamId: number, playerIds: string[]): Promise<DraftQueue> {
    this.requireOwnerOrCommish(actor, teamId);
    await this.team(leagueId, teamId);
    const players = await this.players();
    const ids = [...new Set(playerIds)].filter((id) => players.has(id)).slice(0, MAX_QUEUE);
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM draft_queue WHERE team_id = $1', [teamId]);
      for (const [i, id] of ids.entries()) {
        await q.query('INSERT INTO draft_queue (team_id, player_id, rank) VALUES ($1, $2, $3)', [teamId, id, i]);
      }
    });
    return this.draftQueue(leagueId, teamId);
  }

  async undoPick(leagueId: string, actor: Actor): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (league.draft_status === 'pre') throw conflict('The draft hasn’t started.');
    const last = await one<{ pick_no: number; team_id: number; player_id: string }>(
      this.db,
      'SELECT pick_no, team_id, player_id FROM draft_picks WHERE league_id = $1 ORDER BY pick_no DESC LIMIT 1',
      [leagueId],
    );
    if (!last) throw conflict('No picks to undo.');
    if (league.draft_status === 'complete' && (await one(this.db, 'SELECT 1 FROM transactions WHERE league_id = $1', [leagueId]))) {
      throw conflict('Players have moved since the draft ended, so picks can’t be undone.');
    }
    const now = this.now().toISOString();
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM draft_picks WHERE league_id = $1 AND pick_no = $2', [leagueId, last.pick_no]);
      await q.query(
        `DELETE FROM roster_players WHERE league_id = $1 AND team_id = $2 AND player_id = $3 AND acquired_via = 'draft'`,
        [leagueId, last.team_id, last.player_id],
      );
      // The team gets a full clock back (still frozen if the draft is paused).
      await q.query(
        `UPDATE leagues SET draft_status = 'drafting', pick_started_at = $1, draft_report_json = NULL, draft_recap_at = NULL,
           draft_paused_at = CASE WHEN draft_paused_at IS NULL THEN NULL ELSE $1 END
         WHERE id = $2`,
        [now, leagueId],
      );
    });
  }

  /** Seconds per pick, or null for no clock. Changing it mid-draft restarts the current pick's clock. */
  async setPickClock(leagueId: string, actor: Actor, seconds: number | null): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    if (seconds != null && (!Number.isInteger(seconds) || seconds < MIN_PICK_SECONDS || seconds > MAX_PICK_SECONDS)) {
      throw badRequest(`The pick clock must be between ${MIN_PICK_SECONDS} seconds and ${pickClockLabel(MAX_PICK_SECONDS)}.`);
    }
    const league = await this.league(leagueId);
    if (league.draft_status === 'complete') throw conflict('The draft is over.');
    const now = this.now().toISOString();
    await this.db.query(
      `UPDATE leagues SET pick_seconds = $1,
         pick_started_at = CASE WHEN draft_status = 'drafting' THEN $2 ELSE pick_started_at END,
         draft_paused_at = CASE WHEN draft_paused_at IS NULL THEN NULL ELSE $2 END
       WHERE id = $3`,
      [seconds, now, leagueId],
    );
  }

  /**
   * Slow drafts: run the clock only between these hours (null = around the clock). The pick on
   * the clock keeps the time it has used so far.
   */
  async setDraftWindow(leagueId: string, actor: Actor, window: DraftWindow | null): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const clean = window == null ? null : readDraftWindow(window);
    if (window != null && clean == null) throw badRequest('Choose a start hour before the end hour and a valid time zone.');
    const league = await this.league(leagueId);
    if (league.draft_status === 'complete') throw conflict('The draft is over.');
    // Keep the time already used on the current pick when the rules for counting it change.
    const left = this.clockLeftMs(league);
    const updated = { ...league, draft_window_json: clean ? JSON.stringify(clean) : null };
    let startedAt = league.pick_started_at;
    if (left != null && league.draft_status === 'drafting' && league.pick_seconds != null) {
      const at = league.draft_paused_at != null ? Date.parse(league.draft_paused_at) : this.now().getTime();
      const used = league.pick_seconds * 1000 - left;
      const w = this.draftWindow(updated);
      startedAt = new Date(w ? subtractClockTime(at, used, w) : at - used).toISOString();
    }
    await this.db.query('UPDATE leagues SET draft_window_json = $1, pick_started_at = $2 WHERE id = $3', [
      updated.draft_window_json,
      startedAt,
      leagueId,
    ]);
  }

  /** Pause stops picks and freezes the clock; resuming gives back the time that was left. */
  async pauseDraft(leagueId: string, actor: Actor, paused: boolean): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (league.draft_status !== 'drafting') throw conflict('The draft isn’t running.');
    const now = this.now();
    if (paused && league.draft_paused_at == null) {
      await this.db.query('UPDATE leagues SET draft_paused_at = $1 WHERE id = $2 AND draft_paused_at IS NULL', [now.toISOString(), leagueId]);
    } else if (!paused && league.draft_paused_at != null) {
      // Restart the pick with the clock time it had already used.
      const left = this.clockLeftMs(league);
      const window = this.draftWindow(league);
      const used = left != null && league.pick_seconds != null ? league.pick_seconds * 1000 - left : 0;
      const started = window ? subtractClockTime(now.getTime(), used, window) : now.getTime() - used;
      await this.db.query('UPDATE leagues SET draft_paused_at = NULL, pick_started_at = $1 WHERE id = $2', [
        new Date(started).toISOString(),
        leagueId,
      ]);
    }
  }

  /**
   * Start over: clear every pick, roster, lineup and add/drop and go back to the draft lobby.
   * The draft order, pick clock and teams stay. A finished draft can't be reset once a week
   * has locked, because those lineups have been scored.
   */
  async resetDraft(leagueId: string, actor: Actor): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (league.draft_status === 'pre') throw conflict('The draft hasn’t started.');
    const locked = league.draft_status === 'complete' ? (await this.weeks(league)).find((w) => w.locked) : undefined;
    if (locked) throw conflict(`${locked.label} has already been played, so the draft can’t be reset.`);
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM draft_picks WHERE league_id = $1', [leagueId]);
      await q.query('DELETE FROM roster_players WHERE league_id = $1', [leagueId]);
      await q.query('DELETE FROM lineups WHERE team_id IN (SELECT id FROM teams WHERE league_id = $1)', [leagueId]);
      await q.query('DELETE FROM transactions WHERE league_id = $1', [leagueId]);
      await q.query('DELETE FROM waiver_periods WHERE league_id = $1', [leagueId]);
      await q.query('DELETE FROM trades WHERE league_id = $1', [leagueId]);
      await q.query(
        `UPDATE leagues SET draft_status = 'pre', pick_started_at = NULL, draft_paused_at = NULL, draft_report_json = NULL, draft_recap_at = NULL WHERE id = $1`,
        [leagueId],
      );
    });
  }

  // ----------------------------------------------------------- free agency

  async transact(
    leagueId: string,
    actor: Actor,
    teamId: number,
    addPlayerId: string | null,
    dropPlayerId: string | null,
  ): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    const league = await this.league(leagueId);
    const team = await this.team(leagueId, teamId);
    if (!addPlayerId && !dropPlayerId) throw badRequest('Pick a player to add or drop.');
    if (league.draft_status !== 'complete') throw conflict('Free agency opens after the draft.');
    if (league.allow_free_agency !== 1 && !actor.isCommissioner) throw conflict('Free agency is turned off in this league.');

    // Weekly waivers: managers move players only on their turn. The commissioner can always
    // step in for another team (and doing so on that team's turn counts as their claim).
    const settings = this.waiverSettings(league);
    const onWaivers = league.allow_free_agency === 1 && settings.mode === 'waivers';
    const override = actor.isCommissioner && actor.teamId !== teamId;
    if (onWaivers && !override) await this.requireWaiverTurn(league, teamId);

    const players = await this.players();
    if (addPlayerId && !players.has(addPlayerId)) throw badRequest('Unknown player.');

    // History first: freeze any locked week that still relies on carry-over.
    await this.snapshotLockedWeeks(league, players);
    try {
      await this.db.tx(async (q) => {
        // On waivers, lock the league first (the same order every waiver action uses) and make
        // sure this team is still on the clock.
        const period = onWaivers && addPlayerId ? await this.lockedOpenPeriod(q, league.id) : null;
        const onClock = period ? waiverTurnTeam(period) : null;
        if (onWaivers && addPlayerId && !override && onClock !== teamId) throw conflict('Your waiver turn has ended.');
        // Lock this team's roster rows so two moves by the same team can't overfill it.
        await q.query('SELECT id FROM teams WHERE id = $1 FOR UPDATE', [teamId]);
        const roster = (await this.teamRoster(teamId, q)).map((r) => r.player_id);
        if (dropPlayerId && !roster.includes(dropPlayerId)) throw badRequest('That player isn’t on this roster.');
        if (addPlayerId) {
          const owner = await one(q, 'SELECT team_id FROM roster_players WHERE league_id = $1 AND player_id = $2', [leagueId, addPlayerId]);
          if (owner) throw conflict('That player is already on a roster.');
          const after = roster.length + 1 - (dropPlayerId ? 1 : 0);
          if (after > rosterSize(league.bench_slots)) throw conflict('Your roster is full — choose a player to drop.');
        }
        // A claim by the team on the clock ends its turn.
        const claim = period != null && addPlayerId != null && onClock === teamId;
        if (claim) await this.finishWaiverTurn(q, period, { teamId, outcome: 'pick', playerId: addPlayerId });
        const at = this.now().toISOString();
        if (dropPlayerId) await q.query('DELETE FROM roster_players WHERE league_id = $1 AND player_id = $2', [leagueId, dropPlayerId]);
        if (addPlayerId) {
          await q.query(
            `INSERT INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at) VALUES ($1, $2, $3, $4, $5)`,
            [leagueId, teamId, addPlayerId, claim ? 'waivers' : 'free_agent', at],
          );
        }
        const kind = addPlayerId && dropPlayerId ? 'add_drop' : addPlayerId ? 'add' : 'drop';
        // Moves the commissioner makes on someone else's roster are labeled in the league feed.
        const type = override ? `commish_${kind}` : claim ? `waiver_${kind}` : kind;
        const tx = await one<{ id: number }>(
          q,
          'INSERT INTO transactions (league_id, team_id, type, add_player_id, drop_player_id, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
          [leagueId, teamId, type, addPlayerId, dropPlayerId, at],
        );
        // Tell the league in chat.
        const info = (id: string | null) => (id ? (players.get(id) ?? null) : null);
        const move: ChatMove = { txId: tx!.id, teamId, type, add: info(addPlayerId), drop: info(dropPlayerId) };
        const said = (p: PlayerInfo | null, id: string) => (p ? `${p.name} (${p.position}${p.team && p.position !== 'DEF' ? `, ${p.team}` : ''})` : `player ${id}`);
        const parts = [addPlayerId && `added ${said(move.add, addPlayerId)}`, dropPlayerId && `dropped ${said(move.drop, dropPlayerId)}`].filter(Boolean);
        await q.query('INSERT INTO chat_messages (league_id, team_id, body, created_at, move_json) VALUES ($1, NULL, $2, $3, $4)', [
          leagueId,
          `${team.name} ${parts.join(' and ')}`,
          at,
          JSON.stringify(move),
        ]);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('That player was just picked up by someone else.');
      throw err;
    }
    if (dropPlayerId) await this.releaseFromOpenLineups(league, teamId, dropPlayerId, players);
    if (onWaivers) await this.postWaiverTurn(leagueId, true);
  }

  /**
   * A dropped player whose game hasn't started leaves this team's lineup for a week that's under
   * way (game-time locks). Players who already played stay: those points are history.
   */
  private async releaseFromOpenLineups(league: LeagueRow, teamId: number, playerId: string, players: Map<string, PlayerInfo>) {
    const { weeks, games } = await this.weeksWithGames(league);
    for (const w of weeks.filter((x) => x.locked && !x.closed)) {
      if (this.lockFor(league, w, games.get(w.week) ?? null, players)(playerId)) continue;
      const row = await one<{ slots_json: string }>(this.db, 'SELECT slots_json FROM lineups WHERE team_id = $1 AND week = $2', [
        teamId,
        w.week,
      ]);
      const slots = row ? (JSON.parse(row.slots_json) as LineupSlots) : null;
      if (!slots?.includes(playerId)) continue;
      await this.db.query('UPDATE lineups SET slots_json = $1, updated_at = $2 WHERE team_id = $3 AND week = $4', [
        JSON.stringify(slots.map((x) => (x === playerId ? null : x))),
        nowIso(),
        teamId,
        w.week,
      ]);
    }
  }

  // ------------------------------------------------------------------ trades

  private claimedTeam(t: TeamRow): boolean {
    return t.pin_hash != null || t.account_id != null;
  }

  /** Managers who can vote on a trade: everyone with a real manager except the two teams in it. */
  private tradeVoters(teams: TeamRow[], trade: TradeRow): number[] {
    return teams.filter((t) => this.claimedTeam(t) && t.id !== trade.from_team && t.id !== trade.to_team).map((t) => t.id);
  }

  /** Players whose game has started in a week that's under way (they can't be traded until it's over). */
  private async lockedNow(league: LeagueRow, players: Map<string, PlayerInfo>): Promise<(playerId: string) => boolean> {
    const { weeks, games } = await this.weeksWithGames(league);
    const checks = weeks.filter((w) => w.locked && !w.closed).map((w) => this.lockFor(league, w, games.get(w.week) ?? null, players));
    return (id) => checks.some((locked) => locked(id));
  }

  /** Can this trade happen right now? Returns the reason it can't, or null. */
  private async tradeProblem(
    q: Queryable,
    league: LeagueRow,
    from: number,
    give: string[],
    to: number,
    get: string[],
    players: Map<string, PlayerInfo>,
    locked?: (playerId: string) => boolean,
  ): Promise<string | null> {
    const [fromRoster, toRoster] = await Promise.all([this.teamRoster(from, q), this.teamRoster(to, q)]);
    const mine = new Set(fromRoster.map((r) => r.player_id));
    const theirs = new Set(toRoster.map((r) => r.player_id));
    const name = (id: string) => players.get(id)?.name ?? 'A player';
    const gone = give.find((id) => !mine.has(id)) ?? get.find((id) => !theirs.has(id));
    if (gone) return `${name(gone)} isn’t on that roster anymore.`;
    const size = rosterSize(league.bench_slots);
    if (fromRoster.length - give.length + get.length > size || toRoster.length - get.length + give.length > size) {
      return `Rosters hold ${size} players: one team would have too many. Drop someone first, or even out the players.`;
    }
    const isLocked = locked ?? (await this.lockedNow(league, players));
    const playing = [...give, ...get].find(isLocked);
    if (playing) return `${name(playing)}’s game has started. Trade him after this week’s games.`;
    return null;
  }

  private async tradeRow(leagueId: string, tradeId: number, q: Queryable = this.db): Promise<TradeRow> {
    const row = await one<TradeRow>(q, 'SELECT * FROM trades WHERE id = $1 AND league_id = $2', [tradeId, leagueId]);
    if (!row) throw notFound('That trade isn’t in this league.');
    return row;
  }

  async proposeTrade(
    leagueId: string,
    actor: Actor,
    input: { fromTeamId?: number; toTeamId: number; give: string[]; get: string[]; note?: string | null },
  ): Promise<TradeView> {
    const league = await this.league(leagueId);
    const mode = readTradeMode(league.trade_mode);
    if (mode === 'off') throw conflict('Trades are turned off in this league.');
    if (league.draft_status !== 'complete') throw conflict('Trades open after the draft.');
    const from = input.fromTeamId ?? actor.teamId;
    if (from == null) throw forbidden('Sign in to your team first.');
    this.requireOwnerOrCommish(actor, from);
    if (from === input.toTeamId) throw badRequest('Pick another team to trade with.');
    await Promise.all([this.team(leagueId, from), this.team(leagueId, input.toTeamId)]);
    const give = [...new Set(input.give)];
    const get = [...new Set(input.get)];
    if (give.length === 0 || get.length === 0) throw badRequest('A trade needs at least one player from each team.');
    if (give.length > MAX_TRADE_PLAYERS || get.length > MAX_TRADE_PLAYERS) throw badRequest(`Up to ${MAX_TRADE_PLAYERS} players a side.`);
    const players = await this.players();
    const problem = await this.tradeProblem(this.db, league, from, give, input.toTeamId, get, players);
    if (problem) throw conflict(problem);
    const note = input.note?.trim().slice(0, TRADE_NOTE_MAX) || null;
    const row = await one<{ id: number }>(
      this.db,
      `INSERT INTO trades (league_id, from_team, to_team, give_json, get_json, note, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'proposed', $7) RETURNING id`,
      [leagueId, from, input.toTeamId, JSON.stringify(give), JSON.stringify(get), note, this.now().toISOString()],
    );
    return this.tradeView(leagueId, row!.id, actor);
  }

  /** The other manager answers an offer. (The commissioner answers for teams nobody has claimed.) */
  async respondTrade(leagueId: string, actor: Actor, tradeId: number, accept: boolean): Promise<TradeView> {
    const league = await this.league(leagueId);
    const trade = await this.tradeRow(leagueId, tradeId);
    const toTeam = await this.team(leagueId, trade.to_team);
    const mayAnswer = actor.teamId === trade.to_team || (actor.isCommissioner && !this.claimedTeam(toTeam));
    if (!mayAnswer) throw forbidden('Only the team this trade was offered to can answer it.');
    if (trade.status !== 'proposed') throw conflict('This trade has already been answered.');
    const now = this.now();
    if (!accept) {
      await this.db.query(`UPDATE trades SET status = 'declined', responded_at = $1, closed_at = $1 WHERE id = $2`, [now.toISOString(), tradeId]);
      return this.tradeView(leagueId, tradeId, actor);
    }
    const players = await this.players();
    const problem = await this.tradeProblem(this.db, league, trade.from_team, parseIds(trade.give_json), trade.to_team, parseIds(trade.get_json), players);
    if (problem) throw conflict(problem);
    const mode = readTradeMode(league.trade_mode);
    if (mode === 'off') throw conflict('Trades are turned off in this league.');
    const reviewEnds = mode === 'vote' ? new Date(now.getTime() + TRADE_REVIEW_HOURS * 3_600_000).toISOString() : null;
    await this.db.query(`UPDATE trades SET status = 'review', responded_at = $1, review_ends_at = $2 WHERE id = $3 AND status = 'proposed'`, [
      now.toISOString(),
      reviewEnds,
      tradeId,
    ]);
    if (mode === 'open') await this.executeTrade(league, tradeId);
    return this.tradeView(leagueId, tradeId, actor);
  }

  /** The team that offered a trade takes it back (either team can, while it's under review). */
  async cancelTrade(leagueId: string, actor: Actor, tradeId: number): Promise<TradeView> {
    const trade = await this.tradeRow(leagueId, tradeId);
    const mine = actor.teamId === trade.from_team || (trade.status === 'review' && actor.teamId === trade.to_team);
    if (!mine && !actor.isCommissioner) throw forbidden('That’s not your trade.');
    if (!OPEN_TRADE_STATUSES.includes(trade.status)) throw conflict('This trade is already settled.');
    await this.db.query(`UPDATE trades SET status = 'cancelled', closed_at = $1 WHERE id = $2`, [this.now().toISOString(), tradeId]);
    return this.tradeView(leagueId, tradeId, actor);
  }

  /** The commissioner approves or vetoes a trade under review (in any review mode). */
  async reviewTrade(leagueId: string, actor: Actor, tradeId: number, approve: boolean): Promise<TradeView> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    const trade = await this.tradeRow(leagueId, tradeId);
    if (trade.status !== 'review') throw conflict('This trade isn’t waiting for review.');
    if (approve) await this.executeTrade(league, tradeId);
    else {
      await this.db.query(`UPDATE trades SET status = 'vetoed', closed_at = $1, result_note = $2 WHERE id = $3 AND status = 'review'`, [
        this.now().toISOString(),
        'Vetoed by the commissioner.',
        tradeId,
      ]);
    }
    return this.tradeView(leagueId, tradeId, actor);
  }

  /** Vote mode: another manager votes to veto a trade (or to let it stand). */
  async voteTrade(leagueId: string, actor: Actor, tradeId: number, veto: boolean): Promise<TradeView> {
    const league = await this.league(leagueId);
    if (readTradeMode(league.trade_mode) !== 'vote') throw conflict('This league doesn’t vote on trades.');
    const trade = await this.tradeRow(leagueId, tradeId);
    if (trade.status !== 'review') throw conflict('Voting on this trade is over.');
    const teams = await this.teams(leagueId);
    const voters = this.tradeVoters(teams, trade);
    if (actor.teamId == null || !voters.includes(actor.teamId)) throw forbidden('Only the other managers vote on a trade.');
    await this.db.query(
      `INSERT INTO trade_votes (trade_id, team_id, veto) VALUES ($1, $2, $3)
       ON CONFLICT (trade_id, team_id) DO UPDATE SET veto = EXCLUDED.veto`,
      [tradeId, actor.teamId, veto ? 1 : 0],
    );
    const vetoes = await this.tradeVetoes(tradeId);
    if (vetoes >= vetoesNeeded(voters.length)) {
      await this.db.query(`UPDATE trades SET status = 'vetoed', closed_at = $1, result_note = $2 WHERE id = $3 AND status = 'review'`, [
        this.now().toISOString(),
        `Vetoed by the league (${vetoes} of ${voters.length} managers).`,
        tradeId,
      ]);
    }
    return this.tradeView(leagueId, tradeId, actor);
  }

  private async tradeVetoes(tradeId: number): Promise<number> {
    const row = await one<{ n: number }>(this.db, 'SELECT COUNT(*) AS n FROM trade_votes WHERE trade_id = $1 AND veto = 1', [tradeId]);
    return Number(row?.n ?? 0);
  }

  /** Swap the players. If the trade can't happen anymore, it's marked failed with the reason. */
  private async executeTrade(league: LeagueRow, tradeId: number): Promise<void> {
    const players = await this.players();
    await this.snapshotLockedWeeks(league, players);
    // Read the week locks before the transaction (PGlite has a single connection).
    const locked = await this.lockedNow(league, players);
    let moved: { from: number; to: number; ids: string[] }[] = [];
    await this.db.tx(async (q) => {
      const trade = await one<TradeRow>(q, 'SELECT * FROM trades WHERE id = $1 FOR UPDATE', [tradeId]);
      if (!trade || trade.status !== 'review') return;
      // Lock both rosters, lower team id first (the same order everywhere, so two trades can't deadlock).
      for (const id of [trade.from_team, trade.to_team].sort((a, b) => a - b)) await q.query('SELECT id FROM teams WHERE id = $1 FOR UPDATE', [id]);
      const give = parseIds(trade.give_json);
      const get = parseIds(trade.get_json);
      const at = this.now().toISOString();
      const problem = await this.tradeProblem(q, league, trade.from_team, give, trade.to_team, get, players, locked);
      if (problem) {
        await q.query(`UPDATE trades SET status = 'failed', closed_at = $1, result_note = $2 WHERE id = $3`, [at, problem, tradeId]);
        return;
      }
      moved = [
        { from: trade.from_team, to: trade.to_team, ids: give },
        { from: trade.to_team, to: trade.from_team, ids: get },
      ];
      for (const side of moved) {
        for (const id of side.ids) {
          await q.query(
            `UPDATE roster_players SET team_id = $1, acquired_via = 'trade', acquired_at = $2 WHERE league_id = $3 AND player_id = $4 AND team_id = $5`,
            [side.to, at, league.id, id, side.from],
          );
          await q.query(
            'INSERT INTO transactions (league_id, team_id, type, add_player_id, drop_player_id, created_at) VALUES ($1, $2, $3, $4, NULL, $5)',
            [league.id, side.to, 'trade', id, at],
          );
        }
      }
      await q.query(`UPDATE trades SET status = 'done', closed_at = $1 WHERE id = $2`, [at, tradeId]);
    });
    for (const side of moved) for (const id of side.ids) await this.releaseFromOpenLineups(league, side.from, id, players);
  }

  /** Vote mode: trades whose veto window has closed go through. */
  async settleTrades(leagueId: string): Promise<void> {
    const league = await this.league(leagueId);
    if (readTradeMode(league.trade_mode) !== 'vote') return;
    const due = await this.db.query<{ id: number }>(
      `SELECT id FROM trades WHERE league_id = $1 AND status = 'review' AND review_ends_at IS NOT NULL AND review_ends_at <= $2 ORDER BY id`,
      [leagueId, this.now().toISOString()],
    );
    for (const t of due) await this.executeTrade(league, t.id);
  }

  private async tradeViews(league: LeagueRow, rows: TradeRow[], actor: Actor): Promise<TradeView[]> {
    if (rows.length === 0) return [];
    const teams = await this.teams(league.id);
    const mode = readTradeMode(league.trade_mode);
    const votes = await this.db.query<{ trade_id: number; team_id: number; veto: number }>(
      'SELECT trade_id, team_id, veto FROM trade_votes WHERE trade_id = ANY($1::int[])',
      [rows.map((r) => r.id)],
    );
    const toClaimed = new Map(teams.map((t) => [t.id, this.claimedTeam(t)]));
    return rows.map((r) => {
      const voters = this.tradeVoters(teams, r);
      const mine = votes.find((v) => v.trade_id === r.id && v.team_id === actor.teamId);
      const proposed = r.status === 'proposed';
      const review = r.status === 'review';
      const canVote = mode === 'vote' && review && actor.teamId != null && voters.includes(actor.teamId);
      return {
        id: r.id,
        fromTeamId: r.from_team,
        give: parseIds(r.give_json),
        toTeamId: r.to_team,
        get: parseIds(r.get_json),
        note: r.note,
        status: r.status,
        createdAt: r.created_at,
        respondedAt: r.responded_at,
        reviewEndsAt: r.review_ends_at,
        closedAt: r.closed_at,
        resultNote: r.result_note,
        vetoes: votes.filter((v) => v.trade_id === r.id && v.veto === 1).length,
        vetoesNeeded: mode === 'vote' && Number.isFinite(vetoesNeeded(voters.length)) ? vetoesNeeded(voters.length) : null,
        myVote: mine ? (mine.veto === 1 ? 'veto' : 'keep') : null,
        can: {
          accept: proposed && (actor.teamId === r.to_team || (actor.isCommissioner && !toClaimed.get(r.to_team))),
          decline: proposed && (actor.teamId === r.to_team || (actor.isCommissioner && !toClaimed.get(r.to_team))),
          cancel: (proposed && actor.teamId === r.from_team) || (review && (actor.teamId === r.from_team || actor.teamId === r.to_team)),
          approve: review && actor.isCommissioner,
          veto: review && actor.isCommissioner,
          vote: canVote,
        },
      };
    });
  }

  private async tradeView(leagueId: string, tradeId: number, actor: Actor): Promise<TradeView> {
    const league = await this.league(leagueId);
    const [view] = await this.tradeViews(league, [await this.tradeRow(leagueId, tradeId)], actor);
    return view!;
  }

  /** Open trades first, then the last few settled ones. */
  async trades(leagueId: string, actor: Actor): Promise<TradesResponse> {
    await this.settleTrades(leagueId);
    const league = await this.league(leagueId);
    const rows = await this.db.query<TradeRow>(
      `(SELECT * FROM trades WHERE league_id = $1 AND status IN ('proposed', 'review'))
       UNION ALL
       (SELECT * FROM trades WHERE league_id = $1 AND status NOT IN ('proposed', 'review') ORDER BY id DESC LIMIT 30)`,
      [leagueId],
    );
    rows.sort((a, b) => Number(OPEN_TRADE_STATUSES.includes(b.status)) - Number(OPEN_TRADE_STATUSES.includes(a.status)) || b.id - a.id);
    const views = await this.tradeViews(league, rows, actor);
    const all = await this.playersOrEmpty();
    const players: Record<string, PlayerInfo> = {};
    for (const v of views) for (const id of [...v.give, ...v.get]) if (all.has(id)) players[id] = all.get(id)!;
    return { mode: readTradeMode(league.trade_mode), reviewHours: TRADE_REVIEW_HOURS, trades: views, players };
  }

  /** How many trades are waiting on this manager (for the badge). */
  async tradesWaiting(league: LeagueRow, actor: Actor): Promise<number> {
    if (actor.teamId == null || readTradeMode(league.trade_mode) === 'off') return 0;
    const rows = await this.db.query<TradeRow>(`SELECT * FROM trades WHERE league_id = $1 AND status IN ('proposed', 'review')`, [league.id]);
    if (rows.length === 0) return 0;
    const views = await this.tradeViews(league, rows, actor);
    return views.filter((v) => v.can.accept || v.can.approve || (v.can.vote && v.myVote == null)).length;
  }

  // ------------------------------------------------------------------ history

  private async nextLeagueId(leagueId: string): Promise<string | null> {
    const row = await one<{ id: string }>(this.db, 'SELECT id FROM leagues WHERE previous_league_id = $1 ORDER BY created_at LIMIT 1', [leagueId]);
    return row?.id ?? null;
  }

  private async historyRows(leagueId: string, q: Queryable = this.db): Promise<HistoryEntry[]> {
    const rows = await q.query<{
      id: number;
      season: number;
      champion: string;
      champion_manager: string | null;
      points: number | null;
      runner_up: string | null;
      top_scorer: string | null;
      top_scorer_points: number | null;
      note: string | null;
    }>('SELECT * FROM league_history WHERE league_id = $1 ORDER BY season DESC, id DESC', [leagueId]);
    return rows.map((r) => ({
      id: r.id,
      season: r.season,
      champion: r.champion,
      championManager: r.champion_manager,
      points: r.points,
      runnerUp: r.runner_up,
      topScorer: r.top_scorer,
      topScorerPoints: r.top_scorer_points,
      note: r.note,
    }));
  }

  /** The trophy room: this season's winners and records, and every past season. */
  async history(leagueId: string, actor: Actor): Promise<HistoryResponse> {
    const league = await this.league(leagueId);
    const [scores, seasons, nextLeagueId] = await Promise.all([this.scores(leagueId), this.historyRows(leagueId), this.nextLeagueId(leagueId)]);
    const awards = seasonAwards(scores);
    const all = await this.playersOrEmpty();
    const players: Record<string, PlayerInfo> = {};
    for (const id of [awards.topPlayer?.playerId, awards.bestGame?.playerId]) if (id && all.has(id)) players[id] = all.get(id)!;
    return {
      leagueName: league.name,
      season: league.season,
      awards,
      players,
      seasons,
      nextLeagueId,
      previousLeagueId: league.previous_league_id,
      canEdit: actor.isCommissioner,
      canRenew: actor.isCommissioner && awards.final && nextLeagueId == null,
    };
  }

  async addHistory(leagueId: string, actor: Actor, entry: Omit<HistoryEntry, 'id'>): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    await this.league(leagueId);
    await this.db.query(
      `INSERT INTO league_history (league_id, season, champion, champion_manager, points, runner_up, top_scorer, top_scorer_points, note, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        leagueId,
        entry.season,
        entry.champion.trim(),
        entry.championManager?.trim() || null,
        entry.points,
        entry.runnerUp?.trim() || null,
        entry.topScorer?.trim() || null,
        entry.topScorerPoints,
        entry.note?.trim() || null,
        this.now().toISOString(),
      ],
    );
  }

  async updateHistory(leagueId: string, actor: Actor, id: number, entry: Omit<HistoryEntry, 'id'>): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const rows = await this.db.query(
      `UPDATE league_history SET season = $1, champion = $2, champion_manager = $3, points = $4, runner_up = $5, top_scorer = $6,
         top_scorer_points = $7, note = $8
       WHERE id = $9 AND league_id = $10 RETURNING id`,
      [
        entry.season,
        entry.champion.trim(),
        entry.championManager?.trim() || null,
        entry.points,
        entry.runnerUp?.trim() || null,
        entry.topScorer?.trim() || null,
        entry.topScorerPoints,
        entry.note?.trim() || null,
        id,
        leagueId,
      ],
    );
    if (rows.length === 0) throw notFound('That season isn’t in this league’s history.');
  }

  async deleteHistory(leagueId: string, actor: Actor, id: number): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    await this.db.query('DELETE FROM league_history WHERE id = $1 AND league_id = $2', [id, leagueId]);
  }

  /**
   * Start next season: a new league for the following year with the same name, settings and
   * teams (managers keep their accounts and team PINs), the trophy room carried over, and this
   * season's champion added to it. The draft starts fresh.
   */
  async renewLeague(leagueId: string, actor: Actor, options: RenewOptions = {}): Promise<{ leagueId: string; teamId: number; teamIds: number[] }> {
    if (!actor.isCommissioner || actor.teamId == null) throw forbidden();
    const old = await this.league(leagueId);
    if (await this.nextLeagueId(leagueId)) throw conflict('Next season has already been started.');
    const [scores, allTeams, history] = await Promise.all([this.scores(leagueId), this.teams(leagueId), this.historyRows(leagueId)]);
    const keep = options.teamIds ? new Set([...options.teamIds, actor.teamId]) : null;
    if (keep) for (const id of keep) if (!allTeams.some((t) => t.id === id)) throw badRequest('Unknown team.');
    const teams = keep ? allTeams.filter((t) => keep.has(t.id)) : allTeams;
    // Next season's draft order: last place picks first, a shuffle, or left for later.
    const order = options.order ?? 'later';
    const totals = new Map(scores.standings.map((r) => [r.teamId, r.total]));
    const slotOf = new Map<number, number>();
    if (order === 'reverse' || order === 'winner') {
      const dir = order === 'reverse' ? 1 : -1;
      [...teams]
        .sort((a, b) => dir * ((totals.get(a.id) ?? 0) - (totals.get(b.id) ?? 0)) || b.id - a.id)
        .forEach((t, i) => slotOf.set(t.id, i + 1));
    } else if (order === 'random') {
      const shuffled = [...teams];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      shuffled.forEach((t, i) => slotOf.set(t.id, i + 1));
    }
    const awards = seasonAwards(scores);
    if (!awards.final) throw conflict('Start next season once this one is over.');
    const players = await this.playersOrEmpty();
    const nameOf = (teamId: number | undefined) => teams.find((t) => t.id === teamId);
    const champ = nameOf(awards.leader?.teamId);
    const id = randomId();
    const at = this.now().toISOString();
    const inviteCode = await this.uniqueInviteCode();
    const season = old.season + 1;
    const myNewTeam = await this.db.tx(async (q) => {
      await q.query(
        `INSERT INTO leagues (id, name, season, start_week, max_teams, bench_slots, bench_auto, scoring_json, scoring_source,
           sleeper_league_id, invite_code, allow_free_agency, draft_status, created_at, pick_seconds, waiver_json, lock_mode,
           draft_window_json, trade_mode, previous_league_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, 'pre', $12, $13, $14, $15, $16, $17, $18)`,
        [
          id, old.name, season, old.start_week, old.max_teams, old.bench_slots, old.bench_auto, old.scoring_json, old.scoring_source,
          inviteCode, old.allow_free_agency, at, old.pick_seconds, old.waiver_json, old.lock_mode, old.draft_window_json, old.trade_mode,
          old.id,
        ],
      );
      await this.seedWeekLocks(q, id, season, old.start_week);
      let mine = 0;
      for (const t of teams) {
        const row = await one<{ id: number }>(
          q,
          `INSERT INTO teams (league_id, name, manager_name, sleeper_user_id, avatar, pin_hash, is_commissioner, created_at, account_id,
             logo, color, motto, photo_at, draft_slot, previous_team_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
          [
            id, t.name, t.manager_name, t.sleeper_user_id, t.avatar, t.pin_hash, t.is_commissioner, at, t.account_id, t.logo, t.color, t.motto,
            t.photo_at, slotOf.get(t.id) ?? null, t.id,
          ],
        );
        await q.query(
          `INSERT INTO team_photos (team_id, mime, data, updated_at) SELECT $1, mime, data, updated_at FROM team_photos WHERE team_id = $2`,
          [row!.id, t.id],
        );
        if (t.id === actor.teamId) mine = row!.id;
      }
      // The trophy room: every past season, plus the one that just ended.
      for (const h of [...history].reverse()) {
        await q.query(
          `INSERT INTO league_history (league_id, season, champion, champion_manager, points, runner_up, top_scorer, top_scorer_points, note, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [id, h.season, h.champion, h.championManager, h.points, h.runnerUp, h.topScorer, h.topScorerPoints, h.note, at],
        );
      }
      if (champ && !history.some((h) => h.season === old.season)) {
        const top = awards.topPlayer ? players.get(awards.topPlayer.playerId) : undefined;
        await q.query(
          `INSERT INTO league_history (league_id, season, champion, champion_manager, points, runner_up, top_scorer, top_scorer_points, note, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9)`,
          [
            id,
            old.season,
            champ.name,
            champ.manager_name,
            awards.leader!.total,
            nameOf(awards.runnerUp?.teamId)?.name ?? null,
            top?.name ?? null,
            awards.topPlayer?.points ?? null,
            at,
          ],
        );
      }
      // Tell this season's chat where next season lives.
      await q.query('INSERT INTO chat_messages (league_id, team_id, body, created_at, next_season_json) VALUES ($1, NULL, $2, $3, $4)', [
        old.id,
        `🏆 The ${season} season is set up: same league, fresh draft.`,
        at,
        JSON.stringify({ leagueId: id, season }),
      ]);
      return mine;
    });
    return { leagueId: id, teamId: myNewTeam, teamIds: teams.map((t) => t.id).filter((t) => t !== actor.teamId) };
  }

  // ------------------------------------------------------------------ waivers

  waiverSettings(league: LeagueRow): WaiverSettings {
    let raw: unknown = null;
    try {
      raw = league.waiver_json ? JSON.parse(league.waiver_json) : null;
    } catch {
      raw = null;
    }
    return readWaiverSettings(raw);
  }

  private waiverMode(league: LeagueRow): WaiverSummary['mode'] {
    return league.allow_free_agency !== 1 ? 'off' : this.waiverSettings(league).mode;
  }

  /**
   * When waivers for each week open: the week after `week`'s lock (so its games are done),
   * on the league's waiver day. Pickups are for the next week that hasn't locked.
   */
  private waiverOpenAt(lockAt: string | null, s: WaiverSettings): number | null {
    return lockAt ? nextOpenTime(Date.parse(lockAt) + 86_400_000, s) : null;
  }

  /** Teams from the lowest season total to the highest (ties: later draft slot first). */
  private async waiverOrder(league: LeagueRow, rounds: number): Promise<number[]> {
    const [teams, scores] = await Promise.all([this.teams(league.id), this.scores(league.id).catch(() => null)]);
    const total = new Map((scores?.standings ?? []).map((r) => [r.teamId, r.total]));
    const order = [...teams]
      .sort((a, b) => (total.get(a.id) ?? 0) - (total.get(b.id) ?? 0) || (b.draft_slot ?? 0) - (a.draft_slot ?? 0) || b.id - a.id)
      .map((t) => t.id);
    return Array.from({ length: rounds }, () => order).flat();
  }

  /**
   * Bring waivers up to date: open this week's waivers once their time comes, and move past
   * turns whose clock ran out (the next team's clock starts right when the last one ended).
   * There's no background job, so this runs whenever someone looks.
   */
  private async syncWaivers(league: LeagueRow, weeks?: WeekInfo[]): Promise<WaiverRow | null> {
    const s = this.waiverSettings(league);
    const latest = await one<WaiverRow>(this.db, 'SELECT * FROM waiver_periods WHERE league_id = $1 ORDER BY week DESC LIMIT 1', [league.id]);
    if (this.waiverMode(league) !== 'waivers' || league.draft_status !== 'complete') return latest ?? null;
    const now = this.now().getTime();
    weeks ??= await this.weeks(league);

    // Is a new week's waivers due?
    const upcoming = weeks.findIndex((w) => !w.locked);
    const prev = upcoming > 0 ? weeks[upcoming - 1] : undefined;
    const openAt = prev ? this.waiverOpenAt(prev.lockAt, s) : null;
    const due =
      prev != null &&
      openAt != null &&
      now >= openAt &&
      Date.parse(prev.lockAt!) >= Date.parse(league.created_at) &&
      (!latest || latest.week < weeks[upcoming]!.week);
    const expired = latest != null && latest.closed_at == null && now >= this.waiverDeadline(latest, s);
    if (!due && !expired) return latest ?? null;

    const order = due ? await this.waiverOrder(league, s.rounds) : [];
    return this.db.tx(async (q) => {
      await q.query('SELECT id FROM leagues WHERE id = $1 FOR UPDATE', [league.id]);
      let row = await one<WaiverRow>(q, 'SELECT * FROM waiver_periods WHERE league_id = $1 ORDER BY week DESC LIMIT 1', [league.id]);
      if (due && (!row || row.week < weeks![upcoming]!.week)) {
        if (row && row.closed_at == null) {
          await this.advanceWaivers(q, row, s, openAt!);
          await q.query('UPDATE waiver_periods SET closed_at = $1 WHERE league_id = $2 AND week = $3 AND closed_at IS NULL', [
            new Date(openAt!).toISOString(),
            row.league_id,
            row.week,
          ]);
        }
        const opened = new Date(openAt!).toISOString();
        await q.query(
          `INSERT INTO waiver_periods (league_id, week, order_json, turn, turn_started_at, opened_at) VALUES ($1, $2, $3, 0, $4, $4)
           ON CONFLICT (league_id, week) DO NOTHING`,
          [league.id, weeks![upcoming]!.week, JSON.stringify(order), opened],
        );
        row = await one<WaiverRow>(q, 'SELECT * FROM waiver_periods WHERE league_id = $1 ORDER BY week DESC LIMIT 1', [league.id]);
      }
      if (row && row.closed_at == null) row = await this.advanceWaivers(q, row, s, now);
      return row ?? null;
    });
  }

  /**
   * Each turn's time slot is fixed when waivers open (see turnSlots): whole turns inside the
   * daily hours, the next group of teams starting the following morning. A pass or an early
   * pickup lets the next team start sooner, but doesn't move anyone's deadline.
   */
  private waiverSlots(row: WaiverRow, s: WaiverSettings): { start: number; end: number }[] {
    return turnSlots(Date.parse(row.opened_at), (JSON.parse(row.order_json) as number[]).length, s);
  }

  private turnDeadline(row: WaiverRow, s: WaiverSettings, turn: number): number {
    return turnSlots(Date.parse(row.opened_at), turn + 1, s)[turn]!.end;
  }

  private waiverDeadline(row: WaiverRow, s: WaiverSettings): number {
    return this.turnDeadline(row, s, row.turn);
  }

  /** Time out every turn whose deadline passed by `until`. */
  private async advanceWaivers(q: Queryable, row: WaiverRow, s: WaiverSettings, until: number): Promise<WaiverRow> {
    const order = JSON.parse(row.order_json) as number[];
    const results = JSON.parse(row.results_json) as WaiverTurnResult[];
    let turn = row.turn;
    let started = Date.parse(row.turn_started_at);
    let closed: string | null = row.closed_at;
    let changed = false;
    while (closed == null && turn < order.length) {
      const deadline = this.turnDeadline(row, s, turn);
      if (until < deadline) break;
      results.push({ teamId: order[turn]!, outcome: 'timeout', at: new Date(deadline).toISOString() });
      turn++;
      started = deadline;
      changed = true;
    }
    if (closed == null && turn >= order.length) {
      closed = new Date(started).toISOString();
      changed = true;
    }
    if (!changed) return row;
    const next = { ...row, turn, turn_started_at: new Date(started).toISOString(), results_json: JSON.stringify(results), closed_at: closed };
    await q.query('UPDATE waiver_periods SET turn = $1, turn_started_at = $2, results_json = $3, closed_at = $4 WHERE league_id = $5 AND week = $6', [
      next.turn,
      next.turn_started_at,
      next.results_json,
      next.closed_at,
      row.league_id,
      row.week,
    ]);
    return next;
  }

  /** End the current turn (a claim, a pass or a skip); the next team can go now, with its own deadline. */
  private async finishWaiverTurn(q: Queryable, row: WaiverRow, result: Omit<WaiverTurnResult, 'at'>): Promise<void> {
    const order = JSON.parse(row.order_json) as number[];
    const results = JSON.parse(row.results_json) as WaiverTurnResult[];
    const at = this.now().toISOString();
    results.push({ ...result, at });
    const turn = row.turn + 1;
    await q.query('UPDATE waiver_periods SET turn = $1, turn_started_at = $2, results_json = $3, closed_at = $4 WHERE league_id = $5 AND week = $6', [
      turn,
      at,
      JSON.stringify(results),
      turn >= order.length ? at : null,
      row.league_id,
      row.week,
    ]);
  }

  /** The open waiver period, locked for this transaction, with expired turns moved past. */
  private async lockedOpenPeriod(q: Queryable, leagueId: string): Promise<WaiverRow | null> {
    await q.query('SELECT id FROM leagues WHERE id = $1 FOR UPDATE', [leagueId]);
    const league = await this.league(leagueId, q);
    const row = await one<WaiverRow>(q, 'SELECT * FROM waiver_periods WHERE league_id = $1 AND closed_at IS NULL ORDER BY week DESC LIMIT 1', [leagueId]);
    if (!row) return null;
    const next = await this.advanceWaivers(q, row, this.waiverSettings(league), this.now().getTime());
    return next.closed_at == null ? next : null;
  }

  private async requireWaiverTurn(league: LeagueRow, teamId: number): Promise<void> {
    const s = this.waiverSettings(league);
    const row = await this.syncWaivers(league);
    if (!row || row.closed_at != null) {
      const next = await this.nextWaiverOpen(league, row, s);
      throw conflict(next ? `Waivers are closed. They open ${fmtWaiverTime(next, s)}.` : 'Waivers are closed.');
    }
    const onClock = waiverTurnTeam(row);
    if (onClock !== teamId) {
      const team = onClock != null ? await one<TeamRow>(this.db, 'SELECT * FROM teams WHERE id = $1', [onClock]) : undefined;
      const order = JSON.parse(row.order_json) as number[];
      const mine = order.indexOf(teamId, row.turn);
      throw conflict(
        `It’s ${team?.name ?? 'another team'}’s turn on waivers.${
          mine === -1 ? ' Your turn this week is done.' : mine === row.turn + 1 ? ' You’re up next.' : ' Your turn is coming up.'
        }`,
      );
    }
  }

  /** When the next waivers open, if any are scheduled. */
  private async nextWaiverOpen(league: LeagueRow, latest: WaiverRow | null, s: WaiverSettings, weeks?: WeekInfo[]): Promise<number | null> {
    if (this.waiverMode(league) !== 'waivers') return null;
    weeks ??= await this.weeks(league);
    const now = this.now().getTime();
    // Waivers for week i open after week i-1 locks; find the first one that hasn't happened.
    for (let i = 1; i < weeks.length; i++) {
      const w = weeks[i]!;
      if (w.locked || (latest && latest.week >= w.week)) continue;
      const at = this.waiverOpenAt(weeks[i - 1]!.lockAt, s);
      if (at != null && at > now) return at;
    }
    return null;
  }

  async waiverSummary(league: LeagueRow, weeks?: WeekInfo[]): Promise<WaiverSummary> {
    const mode = this.waiverMode(league);
    if (mode !== 'waivers') return { mode, open: false, week: null, onClockTeamId: null, turn: null, nextOpenAt: null };
    const row = await this.syncWaivers(league, weeks);
    const open = row != null && row.closed_at == null;
    const next = open ? null : await this.nextWaiverOpen(league, row, this.waiverSettings(league), weeks);
    return {
      mode,
      open,
      week: row?.week ?? null,
      onClockTeamId: open ? waiverTurnTeam(row!) : null,
      turn: open ? row!.turn : null,
      nextOpenAt: next != null ? new Date(next).toISOString() : null,
    };
  }

  async waiverState(leagueId: string): Promise<WaiverState> {
    const league = await this.league(leagueId);
    const s = this.waiverSettings(league);
    const mode = this.waiverMode(league);
    const weeks = await this.weeks(league);
    const row = await this.syncWaivers(league, weeks);
    const now = this.now().getTime();
    const open = row != null && row.closed_at == null;
    const next = open ? null : await this.nextWaiverOpen(league, row, s, weeks);
    let results = row ? (JSON.parse(row.results_json) as WaiverTurnResult[]) : [];
    if (row && results.some((r) => r.outcome === 'pick')) {
      // Say who each pick dropped, from the moves saved since these waivers opened.
      const moves = await this.transactionRows(leagueId, { since: row.opened_at });
      results = results.map((r) => {
        const dropPlayerId = r.outcome === 'pick' ? droppedFor(r, moves) : undefined;
        return dropPlayerId === undefined ? r : { ...r, dropPlayerId };
      });
    }
    const all = await this.playersOrEmpty();
    const players: Record<string, PlayerInfo> = {};
    for (const r of results) for (const id of [r.playerId, r.dropPlayerId]) if (id && all.has(id)) players[id] = all.get(id)!;
    const deadline = open ? this.waiverDeadline(row!, s) : null;
    return {
      mode,
      settings: s,
      period: row
        ? {
            week: row.week,
            label: weeks.find((w) => w.week === row.week)?.label ?? `Week ${row.week}`,
            order: JSON.parse(row.order_json) as number[],
            slots: this.waiverSlots(row, s).map((x) => ({ start: new Date(x.start).toISOString(), end: new Date(x.end).toISOString() })),
            turn: row.turn,
            onClockTeamId: open ? waiverTurnTeam(row) : null,
            turnStartedAt: row.turn_started_at,
            deadline: deadline != null ? new Date(deadline).toISOString() : null,
            leftMs: deadline != null ? clockTimeBetween(now, deadline, s) : null,
            clockRunning: open && clockRunning(now, s),
            resumesAt: open && !clockRunning(now, s) ? new Date(nextRunning(now, s)).toISOString() : null,
            results,
            openedAt: row.opened_at,
            closedAt: row.closed_at,
          }
        : null,
      nextOpenAt: next != null ? new Date(next).toISOString() : null,
      players,
    };
  }

  /** The team on the clock passes (or the commissioner skips them). */
  async waiverPass(leagueId: string, actor: Actor): Promise<void> {
    const league = await this.league(leagueId);
    await this.syncWaivers(league);
    await this.db.tx(async (q) => {
      const row = await this.lockedOpenPeriod(q, leagueId);
      if (!row) throw conflict('Waivers aren’t open.');
      const onClock = waiverTurnTeam(row)!;
      if (onClock !== actor.teamId && !actor.isCommissioner) throw forbidden('It’s not your turn.');
      await this.finishWaiverTurn(q, row, { teamId: onClock, outcome: onClock === actor.teamId ? 'pass' : 'skip' });
    });
    await this.postWaiverTurn(leagueId, true);
  }

  /**
   * Open waivers now for the next week that hasn't locked (the commissioner's button), or
   * start that week's waivers over. The order is the current standings, worst first.
   */
  async openWaivers(leagueId: string, actor: Actor): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = await this.league(leagueId);
    if (this.waiverMode(league) !== 'waivers') throw conflict('Turn on weekly waivers in the league settings first.');
    if (league.draft_status !== 'complete') throw conflict('Waivers start after the draft.');
    const weeks = await this.weeks(league);
    const week = weeks.find((w) => !w.locked)?.week;
    if (week == null) throw conflict('The season is over.');
    const s = this.waiverSettings(league);
    const order = await this.waiverOrder(league, s.rounds);
    const now = this.now().toISOString();
    await this.db.tx(async (q) => {
      await q.query('SELECT id FROM leagues WHERE id = $1 FOR UPDATE', [leagueId]);
      await q.query('UPDATE waiver_periods SET closed_at = $1 WHERE league_id = $2 AND closed_at IS NULL AND week <> $3', [now, leagueId, week]);
      await q.query(
        `INSERT INTO waiver_periods (league_id, week, order_json, turn, turn_started_at, results_json, opened_at, closed_at)
         VALUES ($1, $2, $3, 0, $4, '[]', $4, NULL)
         ON CONFLICT (league_id, week) DO UPDATE SET order_json = $3, turn = 0, turn_started_at = $4, results_json = '[]', opened_at = $4, closed_at = NULL`,
        [leagueId, week, JSON.stringify(order), now],
      );
    });
    await this.postWaiverTurn(leagueId, true);
  }

  async closeWaivers(leagueId: string, actor: Actor): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    await this.league(leagueId);
    await this.db.query('UPDATE waiver_periods SET closed_at = $1 WHERE league_id = $2 AND closed_at IS NULL', [this.now().toISOString(), leagueId]);
    await this.postWaiverTurn(leagueId, true);
  }

  // ----------------------------------------------------------- direct messages

  /** Every other team in the league, with the latest message between you and how many you haven't read. */
  async dmInbox(leagueId: string, actor: Actor): Promise<DmInbox> {
    const me = actor.teamId;
    if (me == null) throw forbidden();
    const teams = await this.teams(leagueId);
    const rows = await this.db.query<{
      id: number;
      from_team: number;
      to_team: number;
      body: string;
      created_at: string;
      read_at: string | null;
      image_id: number | null;
    }>(
      `SELECT id, from_team, to_team, body, created_at, read_at, image_id FROM direct_messages
       WHERE league_id = $1 AND (from_team = $2 OR to_team = $2) ORDER BY id`,
      [leagueId, me],
    );
    const threads = teams
      .filter((t) => t.id !== me)
      .map((t) => {
        const mine = rows.filter((r) => r.from_team === t.id || r.to_team === t.id);
        const last = mine.at(-1);
        return {
          teamId: t.id,
          last: last ? { id: last.id, fromTeamId: last.from_team, body: last.body || (last.image_id ? '📷 Photo' : ''), createdAt: last.created_at } : null,
          unread: mine.filter((r) => r.to_team === me && r.read_at == null).length,
        };
      })
      .sort((a, b) => (b.last?.id ?? 0) - (a.last?.id ?? 0));
    return { threads, unread: threads.reduce((n, t) => n + t.unread, 0) };
  }

  /** The conversation with one team (newest 200), marked read. */
  async dmThread(leagueId: string, actor: Actor, withTeamId: number): Promise<DirectMessage[]> {
    const me = actor.teamId;
    if (me == null) throw forbidden();
    if (withTeamId === me) throw badRequest('That’s your own team.');
    await this.team(leagueId, withTeamId);
    await this.db.query('UPDATE direct_messages SET read_at = $1 WHERE league_id = $2 AND to_team = $3 AND from_team = $4 AND read_at IS NULL', [
      this.now().toISOString(),
      leagueId,
      me,
      withTeamId,
    ]);
    const rows = await this.db.query<DmRow>(
      `SELECT id, from_team, body, created_at, image_id, image_width, image_height FROM direct_messages
       WHERE league_id = $1 AND ((from_team = $2 AND to_team = $3) OR (from_team = $3 AND to_team = $2)) ORDER BY id DESC LIMIT 200`,
      [leagueId, me, withTeamId],
    );
    return rows.reverse().map((r) => dmMessage(leagueId, r));
  }

  /** A photo from a private message: only for the two teams in it. */
  async dmImage(leagueId: string, actor: Actor, imageId: number): Promise<{ mime: string; bytes: Buffer }> {
    const row = await one<{ mime: string; data: string }>(
      this.db,
      'SELECT mime, data FROM dm_images WHERE id = $1 AND league_id = $2 AND (from_team = $3 OR to_team = $3)',
      [imageId, leagueId, actor.teamId ?? -1],
    );
    if (!row) throw notFound('That picture isn’t here anymore.');
    return { mime: row.mime, bytes: Buffer.from(row.data, 'base64') };
  }

  async sendDm(
    leagueId: string,
    actor: Actor,
    toTeamId: number,
    body: string,
    photo?: { data: string; width: number; height: number } | null,
  ): Promise<DirectMessage> {
    const me = actor.teamId;
    if (me == null) throw forbidden();
    if (toTeamId === me) throw badRequest('That’s your own team.');
    const text = body.trim();
    if (!text && !photo) throw badRequest('Write a message first.');
    if (text.length > CHAT_MAX_LENGTH) throw badRequest(`Keep it under ${CHAT_MAX_LENGTH} characters.`);
    const image = photo ? decodeImage(photo.data) : null;
    if (photo && (!image || image.mime === 'image/webp')) throw badRequest('That photo couldn’t be read. Try again.');
    if (image && image.bytes.length > MAX_MEME_BYTES) throw badRequest('That photo is too large.');
    await this.team(leagueId, toTeamId);
    const at = this.now().toISOString();
    const row = await this.db.tx(async (q) => {
      const img = image
        ? await one<{ id: number }>(
            q,
            'INSERT INTO dm_images (league_id, from_team, to_team, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
            [leagueId, me, toTeamId, image.mime, image.bytes.toString('base64'), at],
          )
        : null;
      return one<DmRow>(
        q,
        `INSERT INTO direct_messages (league_id, from_team, to_team, body, created_at, image_id, image_width, image_height)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, from_team, body, created_at, image_id, image_width, image_height`,
        [leagueId, me, toTeamId, text, at, img?.id ?? null, img ? photo!.width : null, img ? photo!.height : null],
      );
    });
    return dmMessage(leagueId, row!);
  }

  /** Told how each team's queued claims went when its turn came (the phone alert). */
  onClaims: ((leagueId: string, teamId: number, result: { added: PlayerInfo | null; problems: string[] }) => void) | null = null;

  /** This team's queued waiver claims, in order. */
  async waiverClaims(leagueId: string, actor: Actor): Promise<WaiverClaim[]> {
    if (actor.teamId == null) throw forbidden();
    await this.league(leagueId);
    const rows = await this.db.query<{ id: number; add_player_id: string; drop_player_id: string | null }>(
      'SELECT id, add_player_id, drop_player_id FROM waiver_claims WHERE league_id = $1 AND team_id = $2 ORDER BY priority, id',
      [leagueId, actor.teamId],
    );
    const players = await this.playersOrEmpty();
    const info = (id: string): PlayerInfo => players.get(id) ?? { id, name: `Player ${id}`, position: '', team: null } as PlayerInfo;
    return rows.map((r) => ({ id: r.id, add: info(r.add_player_id), drop: r.drop_player_id ? info(r.drop_player_id) : null }));
  }

  /** Replace this team's queued claims (in priority order). */
  async setWaiverClaims(leagueId: string, actor: Actor, claims: { addPlayerId: string; dropPlayerId: string | null }[]): Promise<WaiverClaim[]> {
    const teamId = actor.teamId;
    if (teamId == null) throw forbidden();
    const league = await this.league(leagueId);
    if (this.waiverMode(league) !== 'waivers') throw conflict('Queued claims are for leagues on weekly waivers.');
    if (league.draft_status !== 'complete') throw conflict('Waivers start after the draft.');
    if (claims.length > MAX_WAIVER_CLAIMS) throw badRequest(`Queue up to ${MAX_WAIVER_CLAIMS} claims.`);
    const players = await this.players();
    const roster = (await this.teamRoster(teamId)).map((r) => r.player_id);
    const full = roster.length >= rosterSize(league.bench_slots);
    const taken = new Set(
      (await this.db.query<{ player_id: string }>('SELECT player_id FROM roster_players WHERE league_id = $1', [leagueId])).map((r) => r.player_id),
    );
    const seen = new Set<string>();
    for (const c of claims) {
      const name = players.get(c.addPlayerId)?.name;
      if (!name) throw badRequest('Unknown player.');
      if (seen.has(c.addPlayerId)) throw badRequest(`${name} is already in your queue.`);
      seen.add(c.addPlayerId);
      if (taken.has(c.addPlayerId)) throw conflict(`${name} is already on a roster.`);
      if (c.dropPlayerId && !roster.includes(c.dropPlayerId)) throw badRequest('That drop isn’t on your roster.');
      if (full && !c.dropPlayerId) throw conflict(`Your roster is full: choose who to drop for ${name}.`);
    }
    const at = this.now().toISOString();
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM waiver_claims WHERE league_id = $1 AND team_id = $2', [leagueId, teamId]);
      for (const [i, c] of claims.entries()) {
        await q.query(
          'INSERT INTO waiver_claims (league_id, team_id, priority, add_player_id, drop_player_id, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
          [leagueId, teamId, i, c.addPlayerId, c.dropPlayerId, at],
        );
      }
    });
    // It may be this team's turn right now.
    await this.postWaiverTurn(leagueId, true);
    return this.waiverClaims(leagueId, actor);
  }

  /**
   * The team on the clock has claims queued: try them in order, and the first that works is its
   * pick (which ends the turn). The queue is used up either way. Returns true if a claim went through.
   */
  private async runQueuedClaims(leagueId: string, teamId: number): Promise<boolean> {
    // Taking the rows is the claim on running them: two lookers can't both run this team's queue.
    const rows = await this.db.query<{ priority: number; id: number; add_player_id: string; drop_player_id: string | null }>(
      'DELETE FROM waiver_claims WHERE league_id = $1 AND team_id = $2 RETURNING priority, id, add_player_id, drop_player_id',
      [leagueId, teamId],
    );
    if (rows.length === 0) return false;
    rows.sort((a, b) => a.priority - b.priority || a.id - b.id);
    const players = await this.playersOrEmpty();
    const problems: string[] = [];
    let added: PlayerInfo | null = null;
    for (const c of rows) {
      try {
        await this.transact(leagueId, { teamId, isCommissioner: false }, teamId, c.add_player_id, c.drop_player_id);
        added = players.get(c.add_player_id) ?? null;
        break;
      } catch (err) {
        problems.push(`${players.get(c.add_player_id)?.name ?? 'A player'}: ${(err as Error).message}`);
        // The turn is over (or waivers closed): nothing else will work.
        if (/turn|closed/i.test((err as Error).message)) break;
      }
    }
    this.onClaims?.(leagueId, teamId, { added, problems });
    return added != null;
  }

  private waiverPostChecked = new Map<string, number>();

  /**
   * Post in chat who's up on waivers (with the deadline and who's next) when a turn starts, and
   * that the week's waivers are done when the last turn ends: once each. Turns that time out move
   * on when someone looks, so the chat checks too (at most every 20 seconds per league).
   */
  async postWaiverTurn(leagueId: string, now = false): Promise<void> {
    const at = this.now().getTime();
    if (!now && at - (this.waiverPostChecked.get(leagueId) ?? 0) < 20_000) return;
    this.waiverPostChecked.set(leagueId, at);
    const league = await this.league(leagueId);
    if (this.waiverMode(league) !== 'waivers' || league.draft_status !== 'complete') return;
    const row = await this.syncWaivers(league);
    if (!row) return;
    const s = this.waiverSettings(league);
    const order = JSON.parse(row.order_json) as number[];
    const done = row.closed_at != null;
    // Old news stays out: a week that closed more than a day ago.
    if (done && at - Date.parse(row.closed_at!) > 86_400_000) return;
    const teams = await this.teams(leagueId);
    const name = (id: number | null) => teams.find((t) => t.id === id)?.name ?? 'A team';
    const teamId = done ? null : (order[row.turn] ?? null);
    // Queued claims run the moment the turn starts; a claim that goes through posts the next turn.
    if (teamId != null && (await this.runQueuedClaims(leagueId, teamId))) return;
    const deadline = done ? null : this.waiverDeadline(row, s);
    const nextOpen = done ? await this.nextWaiverOpen(league, row, s) : null;
    const post: ChatWaiverTurn = {
      week: row.week,
      teamId,
      deadline: deadline != null ? new Date(deadline).toISOString() : null,
      startedAt: done ? row.closed_at! : row.turn_started_at,
      nextTeamId: done ? null : (order[row.turn + 1] ?? null),
      turn: Math.min(row.turn + 1, order.length),
      turns: order.length,
      nextOpenAt: nextOpen != null ? new Date(nextOpen).toISOString() : null,
      timeZone: s.timeZone,
    };
    const label = weekLabel(row.week);
    const body = done
      ? `Waivers are done for ${label}.${nextOpen != null ? ` Next waivers open ${fmtWaiverDate(nextOpen, s)}.` : ''}`
      : `${name(teamId)} is up on waivers (${label}, turn ${post.turn} of ${post.turns}). Deadline ${fmtWaiverDate(deadline!, s)}, ${fmtSpan(deadline! - at)} to make an add/drop.${
          post.nextTeamId != null ? ` Next up: ${name(post.nextTeamId)}.` : ''
        }`;
    const key = `${row.week}:${row.opened_at}:${done ? 'done' : row.turn}`;
    await this.db.query(
      `INSERT INTO chat_messages (league_id, team_id, body, created_at, waiver_json, waiver_key) VALUES ($1, NULL, $2, $3, $4, $5)
       ON CONFLICT (league_id, waiver_key) DO NOTHING`,
      [leagueId, body, new Date(at).toISOString(), JSON.stringify(post), key],
    );
  }

  /** Saved moves, newest first. */
  private async transactionRows(leagueId: string, opts: { since?: string; limit?: number } = {}): Promise<LeagueTransaction[]> {
    const rows = await this.db.query<{
      id: number;
      team_id: number;
      type: string;
      add_player_id: string | null;
      drop_player_id: string | null;
      created_at: string;
    }>('SELECT * FROM transactions WHERE league_id = $1 AND created_at >= $2 ORDER BY id DESC LIMIT $3', [
      leagueId,
      opts.since ?? '',
      opts.limit ?? null,
    ]);
    return rows.map((r) => ({
      id: r.id,
      teamId: r.team_id,
      type: r.type,
      addPlayerId: r.add_player_id,
      dropPlayerId: r.drop_player_id,
      createdAt: r.created_at,
    }));
  }

  /** The league's moves: the latest 200 (for the chat), or every one since the draft. */
  async transactions(leagueId: string, all = false): Promise<TransactionsResponse> {
    await this.league(leagueId);
    const [transactions, infos] = await Promise.all([this.transactionRows(leagueId, all ? {} : { limit: 200 }), this.playersOrEmpty()]);
    const players: Record<string, PlayerInfo> = {};
    for (const t of transactions) {
      for (const id of [t.addPlayerId, t.dropPlayerId]) if (id && infos.has(id)) players[id] = infos.get(id)!;
    }
    return { transactions, players };
  }

  async searchPlayers(
    leagueId: string,
    opts: {
      q?: string;
      position?: string;
      available?: boolean;
      limit?: number;
      sort?: PlayerSort;
      /** Flip the sort (lowest first). */
      asc?: boolean;
      playoffs?: boolean;
      /** An NFL team's abbreviation, or AFC / NFC. */
      nfl?: string;
      status?: PlayoffFilter;
      /** Leave out players who are out, on IR, or doubtful. */
      healthy?: boolean;
      /** Only these players (the manager's draft queue). */
      ids?: string[];
    },
  ): Promise<SearchPlayer[]> {
    const league = await this.league(leagueId);
    const [players, ownerRows, weeks] = await Promise.all([
      this.players(),
      this.db.query<{ player_id: string; team_id: number }>('SELECT player_id, team_id FROM roster_players WHERE league_id = $1', [
        leagueId,
      ]),
      this.weeks(league),
    ]);
    const proj = await this.projectedPoints(league, nextWeek(weeks), players);
    // Playoff teams and games left (from the NFL standings; empty if they can't be loaded).
    const outlook = await this.nflOutlook(league);
    const marks = outlook?.marks ?? {};
    const gamesLeft = outlook?.gamesLeft ?? null;
    const gamesOf = (p: PlayerInfo) => (gamesLeft && p.team ? (gamesLeft[p.team] ?? 0) : null);
    const totalOf = (p: PlayerInfo) => (proj.size && gamesLeft ? Math.round((proj.get(p.id) ?? 0) * (gamesOf(p) ?? 0) * 10) / 10 : null);
    const standing = outlook?.standing ?? {};
    const owners = new Map(ownerRows.map((r) => [r.player_id, r.team_id]));
    const q = opts.q?.trim().toLowerCase();
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const out: SearchPlayer[] = [];
    const byRank = (a: PlayerInfo, b: PlayerInfo) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name);
    const byProj = (a: PlayerInfo, b: PlayerInfo) => (proj.size ? (proj.get(b.id) ?? 0) - (proj.get(a.id) ?? 0) : 0) || byRank(a, b);
    // Seed order: both #1 seeds, then both #2 seeds, …; players off playoff teams last.
    const seedKey = (p: PlayerInfo) => {
      const m = p.team ? marks[p.team] : undefined;
      return m ? m.seed * 2 + (m.conference === 'AFC' ? 0 : 1) : 1e6;
    };
    // Most games left first, then the best of those.
    const byGames = (a: PlayerInfo, b: PlayerInfo) => (gamesOf(b) ?? 0) - (gamesOf(a) ?? 0) || byProj(a, b);
    const byTotal = (a: PlayerInfo, b: PlayerInfo) => (totalOf(b) ?? 0) - (totalOf(a) ?? 0) || byProj(a, b);
    const compare =
      opts.sort === 'seed'
        ? (a: PlayerInfo, b: PlayerInfo) => seedKey(a) - seedKey(b) || byProj(a, b)
        : opts.sort === 'games' && gamesLeft
          ? byGames
          : opts.sort === 'total' && gamesLeft && proj.size
            ? byTotal
            : (opts.sort === 'proj' || opts.sort === 'total') && proj.size
              ? byProj
              : byRank;
    const sorted = [...players.values()].sort(opts.asc ? (a, b) => compare(b, a) : compare);
    const nfl = opts.nfl?.toUpperCase();
    const ids = opts.ids ? new Set(opts.ids) : null;
    for (const p of sorted) {
      if (opts.position && !p.positions.includes(opts.position)) continue;
      if (opts.playoffs && !(p.team && marks[p.team])) continue;
      if (ids && !ids.has(p.id)) continue;
      if (nfl === 'AFC' || nfl === 'NFC' ? NFL_TEAMS[p.team ?? '']?.conference !== nfl : nfl && p.team !== nfl) continue;
      if (opts.status) {
        const st = p.team ? standing[p.team] : undefined;
        if (opts.status === 'playoffs' ? !(p.team && marks[p.team]) : st !== opts.status) continue;
      }
      if (opts.healthy && (UNAVAILABLE.has(p.injury ?? '') || p.injury === 'Doubtful')) continue;
      if (q && !p.name.toLowerCase().includes(q) && p.team?.toLowerCase() !== q) continue;
      const teamId = owners.get(p.id) ?? null;
      if (opts.available && teamId != null) continue;
      // Without a search, hide players who aren't on an NFL team.
      if (!q && !p.team) continue;
      out.push({ ...p, teamId, proj: proj.size ? (proj.get(p.id) ?? 0) : null, games: gamesOf(p), total: totalOf(p) });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** One player's points in each league week so far, and Sleeper's projection for every week still to come. */
  async playerDetail(leagueId: string, playerId: string): Promise<PlayerDetail> {
    const league = await this.league(leagueId);
    const player = (await this.players()).get(playerId);
    if (!player) throw notFound('Player not found.');
    const weeks = await this.weeks(league);
    const next = nextWeek(weeks);
    // The week under way and every week after it, as far ahead as Sleeper projects.
    const ahead = weeks.filter((w) => w.week === next || (!w.locked && (next == null || w.week > next))).map((w) => w.week);
    const only = new Map([[playerId, player]]);
    const [{ stats }, projByWeek, owner] = await Promise.all([
      this.lockedWeekStats(league, weeks),
      Promise.all(ahead.map(async (week) => [week, (await this.projectedPoints(league, week, only)).get(playerId) ?? null] as const)).then(
        (pairs) => new Map(pairs),
      ),
      one<{ team_id: number }>(this.db, 'SELECT team_id FROM roster_players WHERE league_id = $1 AND player_id = $2', [
        leagueId,
        playerId,
      ]),
    ]);
    const scoring = this.scoring(league);
    const [profile, adds, drops] = await Promise.all([
      this.sleeper.getPlayerProfile(playerId).catch(() => null),
      this.sleeper.getTrending('add').catch(() => []),
      this.sleeper.getTrending('drop').catch(() => []),
    ]);
    return {
      player,
      teamId: owner?.team_id ?? null,
      weeks: weeks.map((w) => ({
        week: w.week,
        label: w.label,
        locked: w.locked,
        points: w.locked ? computePoints(stats.get(w.week)?.[playerId], scoring, player.positions) : null,
        projected: projByWeek.get(w.week) ?? null,
      })),
      profile,
      trend: {
        adds: adds.find((t) => t.playerId === playerId)?.count ?? null,
        drops: drops.find((t) => t.playerId === playerId)?.count ?? null,
      },
    };
  }

  /** Sleeper's most added and dropped players today, with who rosters them in this league. */
  async trending(leagueId: string): Promise<TrendingResponse> {
    const [players, owners, adds, drops] = await Promise.all([
      this.players(),
      this.db.query<{ player_id: string; team_id: number }>('SELECT player_id, team_id FROM roster_players WHERE league_id = $1', [
        leagueId,
      ]),
      this.sleeper.getTrending('add'),
      this.sleeper.getTrending('drop'),
    ]);
    const owner = new Map(owners.map((r) => [r.player_id, r.team_id]));
    const resolve = (list: { playerId: string; count: number }[]) =>
      list.flatMap((t) => {
        const player = players.get(t.playerId);
        return player ? [{ player, count: t.count, teamId: owner.get(t.playerId) ?? null }] : [];
      });
    return { adds: resolve(adds).slice(0, 15), drops: resolve(drops).slice(0, 15) };
  }

  // ------------------------------------------------------------ projections

  /**
   * Projected points in league scoring for everyone in `players` that Sleeper projects
   * for `week`. Empty when the week is null or Sleeper has no projections for it.
   */
  private async projectedPoints(league: LeagueRow, week: number | null, players: Map<string, PlayerInfo>): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (week == null || players.size === 0) return out;
    let lines: Record<string, StatLine>;
    try {
      lines = await this.sleeper.getWeekProjections(league.season, week);
    } catch {
      return out; // projections are a nice-to-have
    }
    const scoring = this.scoring(league);
    for (const [id, line] of Object.entries(lines)) {
      const p = players.get(id);
      if (!p) continue;
      const points = computePoints(line, scoring, p.positions);
      if (points !== 0) out.set(id, points);
    }
    return out;
  }

  // ---------------------------------------------------------------- live

  /**
   * Game day: every team's starters for a week with points so far, whose games are still to come,
   * and a projected final (points so far plus each player's projection for what's left of his game).
   * Without a week, it shows the week under way, the one that just ended (for a day and a half), or
   * the next one.
   */
  async live(leagueId: string, requested?: number): Promise<LiveResponse> {
    const league = await this.league(leagueId);
    const scoring = this.scoring(league);
    const warnings: string[] = [];
    const players = await this.playersOrEmpty();
    if (players.size === 0) warnings.push('Player data is unavailable right now.');
    const { weeks: allWeeks, games: lockGames } = await this.weeksWithGames(league);
    const { lineups, rosters, teams, weeks } = await this.snapshotLockedWeeks(league, players, allWeeks);
    const now = this.now().getTime();
    const week = requested != null ? weeks.find((w) => w.week === requested) : liveWeek(weeks, now);
    if (!week) throw notFound('That week isn’t part of this league.');

    // The NFL games: already loaded for game-time locks, else fetched when the week is close.
    const near = Math.abs(defaultLockTime(league.season, week.week).getTime() - now) < SCHEDULE_WINDOW_MS;
    const games = lockGames.get(week.week) ?? (near ? await this.weekGames(league.season, week.week) : null) ?? [];
    const gameOf = new Map(games.flatMap((g) => [[g.home, g] as const, [g.away, g] as const]));
    const anyLive = games.some((g) => g.state === 'in');

    const earlier = weeks.filter((w) => w.locked && w.week < week.week);
    const [current, past, proj] = await Promise.all([
      week.locked
        ? this.sleeper.getWeekStats(league.season, week.week, this.finalSince(week), anyLive ? 60_000 : undefined).catch((err: Error) => {
            warnings.push(`No stats yet (${err.message}).`);
            return { stats: {} as Record<string, StatLine>, stale: false };
          })
        : Promise.resolve({ stats: {} as Record<string, StatLine>, stale: false }),
      this.lockedWeekStats(league, earlier),
      week.closed && games.length > 0 && games.every((g) => g.state === 'post') ? Promise.resolve(new Map<string, number>()) : this.projectedPoints(league, week.week, players),
    ]);
    if (current.stale) warnings.push('Showing saved stats: Sleeper couldn’t be reached.');
    const pointsIn = (w: number, id: string, line = w === week.week ? current.stats[id] : past.stats.get(w)?.[id]) =>
      computePoints(line, scoring, players.get(id)?.positions ?? []);

    const used: Record<string, PlayerInfo> = {};
    const liveTeams = teams.map((t) => {
      const effective = this.effectiveLineups(weeks, this.toEntries(rosters.get(t.id) ?? [], players), lineups.get(t.id) ?? new Map());
      const before = roundPoints(
        earlier.reduce((sum, w) => sum + effective.get(w.week)!.slots.reduce((s, id) => s + (id ? pointsIn(w.week, id) : 0), 0), 0),
      );
      const starters: LiveStarter[] = effective.get(week.week)!.slots.map((id, slot) => {
        if (!id) return { slot, playerId: null, points: 0, projection: null, projected: 0, state: 'unknown' as LiveState };
        const p = players.get(id);
        if (p) used[id] = p;
        const points = week.locked ? roundPoints(pointsIn(week.week, id)) : 0;
        const projection = proj.has(id) ? roundPoints(proj.get(id)!) : null;
        const game = p?.team ? gameOf.get(p.team) : undefined;
        const state: LiveState = game ? game.state : games.length > 0 ? 'bye' : 'unknown';
        // Share of his game still to play: all of it before kickoff, none once it's over (or he has no game).
        const remaining =
          state === 'pre' ? 1 : state === 'in' ? (game?.remaining ?? 0.5) : state === 'unknown' ? (week.locked ? 0 : 1) : 0;
        const line = week.locked ? gameStatLine(current.stats[id], p?.position ?? '') : [];
        return { slot, playerId: id, points, projection, projected: roundPoints(points + (projection ?? 0) * remaining), state, ...(line.length ? { line } : {}) };
      });
      const count = (states: LiveState[]) => starters.filter((s) => s.playerId && states.includes(s.state)).length;
      return {
        teamId: t.id,
        points: roundPoints(starters.reduce((s, x) => s + x.points, 0)),
        projected: roundPoints(starters.reduce((s, x) => s + x.projected, 0)),
        before,
        toPlay: count(week.locked ? ['pre'] : ['pre', 'unknown']),
        playing: count(['in']),
        done: count(week.locked ? ['post', 'bye', 'unknown'] : ['post', 'bye']),
        starters,
      };
    });
    liveTeams.sort((a, b) => (week.locked ? b.points - a.points : 0) || b.projected - a.projected || a.teamId - b.teamId);

    const soon = games.some((g) => g.state === 'pre' && Date.parse(g.kickoff) - now < 15 * 60_000);
    return {
      week: week.week,
      label: week.label,
      locked: week.locked,
      closed: week.closed,
      teams: liveTeams,
      games: [...games].sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || a.id.localeCompare(b.id)),
      players: used,
      hasProjections: proj.size > 0,
      warnings,
      updatedAt: this.now().toISOString(),
      refreshIn: anyLive ? 30 : soon ? 60 : 300,
    };
  }

  // ---------------------------------------------------------------- chat

  async chat(leagueId: string, limit = 150, gifs = false): Promise<ChatResponse> {
    await this.league(leagueId);
    const rows = await this.db.query<{
      id: number;
      team_id: number | null;
      body: string;
      created_at: string;
      gif_json: string | null;
      awards_json: string | null;
      draft_json: string | null;
      move_json: string | null;
      waiver_json: string | null;
      next_season_json: string | null;
    }>(
      'SELECT id, team_id, body, created_at, gif_json, awards_json, draft_json, move_json, waiver_json, next_season_json FROM chat_messages WHERE league_id = $1 ORDER BY id DESC LIMIT $2',
      [leagueId, Math.min(Math.max(limit, 1), 300)],
    );
    rows.reverse();
    const since = rows[0]?.id ?? 0;
    const [reactions, polls, votes] = rows.length
      ? await Promise.all([
          this.db.query<{ message_id: number; team_id: number; emoji: string }>(
            `SELECT r.message_id, r.team_id, r.emoji FROM chat_reactions r
               JOIN chat_messages m ON m.id = r.message_id
              WHERE m.league_id = $1 AND m.id >= $2
              ORDER BY r.team_id`,
            [leagueId, since],
          ),
          this.db.query<{ message_id: number; options_json: string }>(
            `SELECT p.message_id, p.options_json FROM chat_polls p
               JOIN chat_messages m ON m.id = p.message_id
              WHERE m.league_id = $1 AND m.id >= $2`,
            [leagueId, since],
          ),
          this.db.query<{ message_id: number; team_id: number; choice: number }>(
            `SELECT v.message_id, v.team_id, v.choice FROM chat_poll_votes v
               JOIN chat_messages m ON m.id = v.message_id
              WHERE m.league_id = $1 AND m.id >= $2
              ORDER BY v.team_id`,
            [leagueId, since],
          ),
        ])
      : [[], [], []];
    const byMessage = new Map<number, Record<string, number[]>>();
    for (const r of reactions) {
      const entry = byMessage.get(r.message_id) ?? {};
      (entry[r.emoji] ??= []).push(r.team_id);
      byMessage.set(r.message_id, entry);
    }
    const pollFor = new Map<number, ChatPoll>();
    for (const p of polls) pollFor.set(p.message_id, { options: JSON.parse(p.options_json) as string[], votes: {} });
    for (const v of votes) {
      const poll = pollFor.get(v.message_id);
      if (poll) (poll.votes[v.choice] ??= []).push(v.team_id);
    }
    return {
      messages: rows.map((r) => ({
        id: r.id,
        teamId: r.team_id,
        body: r.body,
        createdAt: r.created_at,
        reactions: byMessage.get(r.id) ?? {},
        gif: r.gif_json ? (JSON.parse(r.gif_json) as ChatGif) : null,
        poll: pollFor.get(r.id) ?? null,
        awards: r.awards_json ? (JSON.parse(r.awards_json) as RecapResponse) : null,
        draftRecap: r.draft_json ? (JSON.parse(r.draft_json) as DraftReport) : null,
        move: r.move_json ? (JSON.parse(r.move_json) as ChatMove) : null,
        waiverTurn: r.waiver_json ? (JSON.parse(r.waiver_json) as ChatWaiverTurn) : null,
        nextSeason: r.next_season_json ? (JSON.parse(r.next_season_json) as { leagueId: string; season: number }) : null,
      })),
      reactions: CHAT_REACTIONS,
      gifs,
    };
  }

  /**
   * Post a message: text, optionally with a GIF, or a poll (the text is its question).
   * Returns what the alerts need: the new id and who was @mentioned.
   */
  async postChat(
    leagueId: string,
    actor: Actor,
    body: string,
    extra: { gif?: ChatGif | null; poll?: string[] | null } = {},
  ): Promise<{ id: number; mentions: number[] | 'all' }> {
    if (actor.teamId == null) throw forbidden('Sign in to your team to chat.');
    const text = body.trim();
    const gif = extra.gif ?? null;
    if (!text && !gif) throw badRequest('Write something first.');
    if (text.length > CHAT_MAX_LENGTH) throw badRequest(`Keep messages under ${CHAT_MAX_LENGTH} characters.`);
    if (gif && !(gif.kind === 'custom' ? gif.url.startsWith(`/api/leagues/${leagueId}/chat-images/`) : isKlipyUrl(gif.url))) {
      throw badRequest('GIFs come from KLIPY.');
    }
    if (gif?.previewUrl && !isKlipyUrl(gif.previewUrl)) throw badRequest('GIFs come from KLIPY.');
    let options: string[] | null = null;
    if (extra.poll) {
      if (!text) throw badRequest('Ask a question for the poll.');
      const seen = new Set<string>();
      options = extra.poll
        .map((o) => o.trim())
        .filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()));
      if (options.length < POLL_MIN_OPTIONS) throw badRequest(`A poll needs at least ${POLL_MIN_OPTIONS} different choices.`);
      if (options.length > POLL_MAX_OPTIONS) throw badRequest(`A poll can have up to ${POLL_MAX_OPTIONS} choices.`);
      if (options.some((o) => o.length > POLL_OPTION_MAX)) throw badRequest(`Keep each choice under ${POLL_OPTION_MAX} characters.`);
    }
    await this.league(leagueId);
    const teamIds = (await this.teams(leagueId)).map((t) => t.id);
    const id = await this.db.tx(async (q) => {
      const [row] = await q.query<{ id: number }>(
        'INSERT INTO chat_messages (league_id, team_id, body, created_at, gif_json) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [
          leagueId,
          actor.teamId,
          text,
          this.now().toISOString(),
          gif
            ? JSON.stringify({
                id: gif.id,
                url: gif.url,
                width: gif.width,
                height: gif.height,
                title: gif.title.slice(0, 120),
                kind: gif.kind ?? 'gif',
                previewUrl: gif.previewUrl ?? null,
              })
            : null,
        ],
      );
      if (options) await q.query('INSERT INTO chat_polls (message_id, options_json) VALUES ($1, $2)', [row!.id, JSON.stringify(options)]);
      return row!.id;
    });
    return { id, mentions: mentionedTeams(text, teamIds) };
  }

  /** Post a meme made in the meme maker, or a photo from the phone: the picture is kept with the league, then sent like a GIF. */
  async postMeme(
    leagueId: string,
    actor: Actor,
    input: { data: string; width: number; height: number; title: string; body: string; photo?: boolean },
  ): Promise<{ id: number; mentions: number[] | 'all' }> {
    if (actor.teamId == null) throw forbidden('Sign in to your team to chat.');
    await this.league(leagueId);
    const what = input.photo ? 'photo' : 'meme';
    const image = decodeImage(input.data);
    if (!image || image.mime === 'image/webp') throw badRequest(`That ${what} couldn’t be read. Try again.`);
    if (image.bytes.length > MAX_MEME_BYTES) throw badRequest(`That ${what} is too large.`);
    const row = await one<{ id: number }>(
      this.db,
      'INSERT INTO chat_images (league_id, team_id, mime, data, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [leagueId, actor.teamId, image.mime, image.bytes.toString('base64'), this.now().toISOString()],
    );
    return this.postChat(leagueId, actor, input.body, {
      gif: { id: String(row!.id), kind: 'custom', url: chatImagePath(leagueId, row!.id), width: input.width, height: input.height, title: input.title },
    });
  }

  async chatImage(leagueId: string, imageId: number): Promise<{ mime: string; bytes: Buffer }> {
    const row = await one<{ mime: string; data: string }>(this.db, 'SELECT mime, data FROM chat_images WHERE id = $1 AND league_id = $2', [
      imageId,
      leagueId,
    ]);
    if (!row) throw notFound('That picture isn’t here anymore.');
    return { mime: row.mime, bytes: Buffer.from(row.data, 'base64') };
  }

  /** Vote in a poll; voting for the same choice again takes the vote back. */
  async votePoll(leagueId: string, actor: Actor, messageId: number, choice: number): Promise<void> {
    if (actor.teamId == null) throw forbidden('Sign in to your team to vote.');
    const poll = await one<{ options_json: string }>(
      this.db,
      `SELECT p.options_json FROM chat_polls p JOIN chat_messages m ON m.id = p.message_id WHERE p.message_id = $1 AND m.league_id = $2`,
      [messageId, leagueId],
    );
    if (!poll) throw notFound('Poll not found.');
    const options = JSON.parse(poll.options_json) as string[];
    if (!Number.isInteger(choice) || choice < 0 || choice >= options.length) throw badRequest('Pick one of the poll’s choices.');
    const removed = await this.db.query(
      'DELETE FROM chat_poll_votes WHERE message_id = $1 AND team_id = $2 AND choice = $3 RETURNING choice',
      [messageId, actor.teamId, choice],
    );
    if (removed.length === 0) {
      await this.db.query(
        `INSERT INTO chat_poll_votes (message_id, team_id, choice) VALUES ($1, $2, $3)
         ON CONFLICT (message_id, team_id) DO UPDATE SET choice = EXCLUDED.choice`,
        [messageId, actor.teamId, choice],
      );
    }
  }

  /** Add a reaction, or take it back if this team already left that emoji. */
  async reactToChat(leagueId: string, actor: Actor, messageId: number, emoji: string): Promise<void> {
    if (actor.teamId == null) throw forbidden('Sign in to your team to react.');
    if (!(CHAT_REACTIONS as readonly string[]).includes(emoji)) throw badRequest('Pick one of the reaction emoji.');
    const message = await one(this.db, 'SELECT id FROM chat_messages WHERE id = $1 AND league_id = $2', [messageId, leagueId]);
    if (!message) throw notFound('Message not found.');
    const removed = await this.db.query(
      'DELETE FROM chat_reactions WHERE message_id = $1 AND team_id = $2 AND emoji = $3 RETURNING message_id',
      [messageId, actor.teamId, emoji],
    );
    if (removed.length === 0) {
      await this.db.query('INSERT INTO chat_reactions (message_id, team_id, emoji) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [
        messageId,
        actor.teamId,
        emoji,
      ]);
    }
  }

  async deleteChat(leagueId: string, actor: Actor, messageId: number): Promise<void> {
    const message = await one<{ team_id: number | null; gif_json: string | null }>(
      this.db,
      'SELECT team_id, gif_json FROM chat_messages WHERE id = $1 AND league_id = $2',
      [messageId, leagueId],
    );
    if (!message) throw notFound('Message not found.');
    if (message.team_id !== actor.teamId && !actor.isCommissioner) throw forbidden('You can only delete your own messages.');
    await this.db.query('DELETE FROM chat_messages WHERE id = $1', [messageId]);
    // A meme made in the app goes with its message.
    const gif = message.gif_json ? (JSON.parse(message.gif_json) as ChatGif) : null;
    if (gif?.kind === 'custom' && /^\d+$/.test(gif.id)) {
      await this.db.query('DELETE FROM chat_images WHERE id = $1 AND league_id = $2', [Number(gif.id), leagueId]);
    }
  }

  // ---------------------------------------------------------------- scoring

  private finalSince(week: WeekInfo): number | null {
    return week.lockAt ? Date.parse(week.lockAt) + WEEK_FINAL_AFTER_MS : null;
  }

  private async lockedWeekStats(league: LeagueRow, weeks: WeekInfo[], maxAgeMs?: number) {
    const warnings: string[] = [];
    const stats = new Map<number, Record<string, Record<string, number | null | undefined>>>();
    await Promise.all(
      weeks
        .filter((w) => w.locked)
        .map(async (w) => {
          try {
            const res = await this.sleeper.getWeekStats(league.season, w.week, this.finalSince(w), maxAgeMs);
            stats.set(w.week, res.stats);
            if (res.stale) warnings.push(`${w.label}: showing saved stats — Sleeper couldn’t be reached.`);
          } catch (err) {
            stats.set(w.week, {});
            warnings.push(`${w.label}: no stats yet (${(err as Error).message}).`);
          }
        }),
    );
    return { stats, warnings };
  }

  /** Your place, season total and this week's points, for the league tiles on the home page. */
  async glance(leagueId: string, teamId: number | null): Promise<LeagueGlance> {
    const league = await this.league(leagueId);
    const teams = await this.teams(leagueId);
    const base: LeagueGlance = {
      draftStatus: league.draft_status as LeagueGlance['draftStatus'],
      draftAt: league.draft_status === 'pre' ? league.draft_at : null,
      rank: null,
      teams: teams.length,
      total: null,
      behind: null,
      week: null,
    };
    if (league.draft_status !== 'complete' || teamId == null) return base;
    const scores = await this.scores(leagueId);
    const row = scores.standings.find((r) => r.teamId === teamId);
    if (!row) return base;
    const played = scores.weeks.filter((w) => w.locked);
    const current = played.find((w) => w.live) ?? played[played.length - 1];
    const leader = scores.standings[0]?.total ?? row.total;
    return {
      ...base,
      rank: played.length ? row.rank : null,
      total: row.total,
      behind: roundPoints(Math.max(0, leader - row.total)),
      week: current ? { label: current.label, points: row.weeks[current.week] ?? 0, live: current.live, final: !current.live } : null,
    };
  }

  async scores(leagueId: string): Promise<ScoresResponse> {
    const league = await this.league(leagueId);
    const scoring = this.scoring(league);
    const warnings: string[] = [];
    let players: Map<string, PlayerInfo>;
    try {
      players = await this.players();
    } catch (err) {
      players = new Map();
      warnings.push(`Player data unavailable: ${(err as Error).message}`);
    }
    const { lineups, rosters, teams, weeks } = await this.snapshotLockedWeeks(league, players);
    const next = nextWeek(weeks);
    const [{ stats, warnings: statWarnings }, proj] = await Promise.all([
      this.lockedWeekStats(league, weeks),
      this.projectedPoints(league, next, players),
    ]);
    warnings.push(...statWarnings);

    const teamWeeks: TeamWeekScore[] = [];
    const usedPlayers: Record<string, PlayerInfo> = {};
    for (const team of teams) {
      const effective = this.effectiveLineups(
        weeks,
        this.toEntries(rosters.get(team.id) ?? [], players),
        lineups.get(team.id) ?? new Map(),
      );
      for (const w of weeks) {
        const slots = effective.get(w.week)!.slots;
        const weekStats = stats.get(w.week);
        const starters = slots.map((playerId, slot) => {
          if (playerId && players.has(playerId)) usedPlayers[playerId] = players.get(playerId)!;
          const p = playerId ? players.get(playerId) : undefined;
          const points = w.locked && playerId ? computePoints(weekStats?.[playerId], scoring, p?.positions ?? []) : 0;
          const line = w.locked && playerId ? gameStatLine(weekStats?.[playerId], p?.position ?? '') : [];
          return { slot, playerId, points, ...(line.length ? { line } : {}) };
        });
        teamWeeks.push({
          teamId: team.id,
          week: w.week,
          total: roundPoints(starters.reduce((s, x) => s + x.points, 0)),
          starters,
        });
      }
    }

    const standings = teams
      .map((team) => {
        const rows = teamWeeks.filter((tw) => tw.teamId === team.id);
        const byWeek: Record<number, number> = {};
        rows.forEach((r) => (byWeek[r.week] = r.total));
        return { teamId: team.id, total: roundPoints(rows.reduce((s, r) => s + r.total, 0)), weeks: byWeek, rank: 0 };
      })
      .sort((a, b) => b.total - a.total);
    standings.forEach((row, i) => {
      row.rank = i > 0 && standings[i - 1].total === row.total ? standings[i - 1].rank : i + 1;
    });

    let projected: ScoresResponse['projected'] = null;
    if (next != null && proj.size) {
      const totals: Record<number, number> = {};
      for (const tw of teamWeeks) {
        if (tw.week !== next) continue;
        totals[tw.teamId] = roundPoints(tw.starters.reduce((sum, x) => sum + (x.playerId ? (proj.get(x.playerId) ?? 0) : 0), 0));
      }
      projected = { week: next, totals };
    }

    // How many of each team's players are still playing (postseason) or on playoff teams (before).
    let alive: ScoresResponse['alive'] = null;
    const outlook = league.draft_status === 'complete' ? await this.nflOutlook(league) : null;
    if (outlook && (outlook.phase !== 'regular' || Object.keys(outlook.marks).length > 0)) {
      const counts: Record<number, { alive: number; total: number }> = {};
      for (const team of teams) {
        const roster = rosters.get(team.id) ?? [];
        counts[team.id] = {
          alive: roster.filter((r) => teamAlive(players.get(r.player_id)?.team, outlook.marks)).length,
          total: roster.length,
        };
      }
      alive = { phase: outlook.phase, counts };
    }

    const now = this.now().getTime();
    return {
      standings,
      projected,
      alive,
      weeks: weeks.map((w) => {
        const final = this.finalSince(w);
        return { week: w.week, label: w.label, locked: w.locked, live: w.locked && (final == null || now < final) };
      }),
      teamWeeks,
      players: usedPlayers,
      warnings,
      updatedAt: nowIso(),
    };
  }

  /**
   * When the last pick is in, post the draft recap (grades, the steal and the reach) to the league
   * chat, once. Leagues imported from Sleeper (no picks here) and drafts that ended more than two
   * days ago get none. Returns whether it posted.
   */
  async postDraftRecap(leagueId: string): Promise<boolean> {
    const league = await this.league(leagueId);
    if (league.draft_status !== 'complete' || league.draft_recap_at) return false;
    const last = await one<{ at: string | null }>(this.db, 'SELECT MAX(made_at) AS at FROM draft_picks WHERE league_id = $1', [leagueId]);
    if (!last?.at || this.now().getTime() - Date.parse(last.at) > 2 * 86_400_000) return false;
    const claimed = await this.db.query<{ id: string }>(
      "UPDATE leagues SET draft_recap_at = $1 WHERE id = $2 AND draft_status = 'complete' AND draft_recap_at IS NULL RETURNING id",
      [nowIso(), leagueId],
    );
    if (claimed.length === 0) return false;
    try {
      const report = await this.draftReport(leagueId);
      await this.db.query('INSERT INTO chat_messages (league_id, team_id, body, created_at, draft_json) VALUES ($1, NULL, $2, $3, $4)', [
        leagueId,
        '🏈 The draft is in the books',
        nowIso(),
        JSON.stringify(report),
      ]);
      return true;
    } catch (err) {
      await this.db.query('UPDATE leagues SET draft_recap_at = NULL WHERE id = $1', [leagueId]);
      throw err;
    }
  }

  /**
   * Once a week's NFL games are all final, post that week's awards to the league chat, once.
   * Runs when someone opens chat and from the daily run. Returns the week
   * posted, or null.
   */
  async postWeeklyAwards(leagueId: string): Promise<number | null> {
    const league = await this.league(leagueId);
    if (league.draft_status !== 'complete') return null;
    let core: NflCore;
    try {
      core = await this.nflCore(league.season);
    } catch {
      return null;
    }
    const weeks = await this.weeks(league);
    const finished = weeks.filter((w) => {
      if (!w.locked) return false;
      // Placeholder games (TBD) don't count.
      const games = core.games.filter((g) => g.week === w.week && isNflTeam(g.home) && isNflTeam(g.away));
      return games.length > 0 && games.every((g) => isFinal(g));
    });
    const week = finished[finished.length - 1]?.week;
    if (week == null) return null;
    if (await one(this.db, 'SELECT 1 FROM weekly_awards WHERE league_id = $1 AND week = $2', [leagueId, week])) return null;
    // Claim the week first so two page loads can't both post.
    const claimed = await this.db.query<{ week: number }>(
      'INSERT INTO weekly_awards (league_id, week, posted_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING week',
      [leagueId, week, nowIso()],
    );
    if (claimed.length === 0) return null;
    try {
      const recap = await this.recap(leagueId, week);
      if (!recap.teams.some((t) => t.points !== 0)) {
        await this.db.query('DELETE FROM weekly_awards WHERE league_id = $1 AND week = $2', [leagueId, week]);
        return null;
      }
      await this.db.query('INSERT INTO chat_messages (league_id, team_id, body, created_at, awards_json) VALUES ($1, NULL, $2, $3, $4)', [
        leagueId,
        `🏆 ${recap.label} awards are in`,
        nowIso(),
        JSON.stringify({ ...recap, final: true }),
      ]);
      return week;
    } catch (err) {
      await this.db.query('DELETE FROM weekly_awards WHERE league_id = $1 AND week = $2', [leagueId, week]);
      throw err;
    }
  }

  /** A manager's season so far (or the whole season, once it's over), for the shareable Wrapped card. */
  async wrapped(leagueId: string, teamId: number): Promise<WrappedResponse> {
    const league = await this.league(leagueId);
    await this.team(leagueId, teamId);
    const scores = await this.scores(leagueId);
    const started = scores.weeks.filter((w) => w.locked);
    if (started.length === 0) throw conflict('Wrapped opens once the first week kicks off.');
    const [players, weeks, rosters, picks, moves] = await Promise.all([
      this.playersOrEmpty(),
      this.weeks(league),
      this.leagueRosters(leagueId),
      this.db.query<{ pick_no: number; player_id: string }>('SELECT pick_no, player_id FROM draft_picks WHERE league_id = $1 AND team_id = $2 ORDER BY pick_no', [
        leagueId,
        teamId,
      ]),
      one<{ n: number | string }>(this.db, "SELECT COUNT(*) AS n FROM transactions WHERE league_id = $1 AND team_id = $2 AND type <> 'draft'", [leagueId, teamId]),
    ]);
    const { stats } = await this.lockedWeekStats(league, weeks);
    const scoring = this.scoring(league);
    const pointsIn = (week: number, id: string) => roundPoints(computePoints(stats.get(week)?.[id], scoring, players.get(id)?.positions ?? []));
    const mine = scores.teamWeeks.filter((tw) => tw.teamId === teamId && started.some((w) => w.week === tw.week));
    const label = (week: number) => scores.weeks.find((w) => w.week === week)?.label ?? weekLabel(week);
    const row = scores.standings.find((s) => s.teamId === teamId)!;

    const byPoints = [...mine].sort((a, b) => b.total - a.total);
    const bestWeek = byPoints[0] ? { week: byPoints[0].week, label: label(byPoints[0].week), points: byPoints[0].total } : null;
    const lowest = byPoints[byPoints.length - 1];
    const worstWeek = lowest && byPoints.length > 1 ? { week: lowest.week, label: label(lowest.week), points: lowest.total } : null;

    // Points as a starter for this team.
    const asStarter = new Map<string, number>();
    for (const tw of mine) for (const st of tw.starters) if (st.playerId) asStarter.set(st.playerId, (asStarter.get(st.playerId) ?? 0) + st.points);
    const top = [...asStarter.entries()].sort((a, b) => b[1] - a[1])[0];
    const mvp = top && top[1] > 0 ? { playerId: top[0], points: roundPoints(top[1]) } : null;

    // Draft picks: everything they've scored in the league's weeks since.
    const scored = (id: string) => roundPoints(started.reduce((sum, w) => sum + pointsIn(w.week, id), 0));
    const first = picks[0];
    const firstPick = first ? { playerId: first.player_id, pickNo: first.pick_no, points: scored(first.player_id) } : null;
    const teamsCount = scores.standings.length;
    const gemRow = picks
      .filter((p) => p.pick_no > teamsCount)
      .map((p) => ({ playerId: p.player_id, pickNo: p.pick_no, points: scored(p.player_id) }))
      .sort((a, b) => b.points - a.points)[0];
    const gem = gemRow && gemRow.points > 0 ? gemRow : null;

    // Points left on the bench: each week's best lineup (from the roster and that week's starters) minus the real one.
    const roster = (rosters.get(teamId) ?? []).map((r) => r.player_id);
    let benchPoints = 0;
    for (const tw of mine) {
      const ids = [...new Set([...roster, ...tw.starters.map((s) => s.playerId).filter((x): x is string => x != null)])];
      const entries = ids.map((id) => ({ playerId: id, positions: players.get(id)?.positions ?? [] }));
      const best = optimalLineup(entries, (id) => pointsIn(tw.week, id)).reduce((sum, id) => sum + (id ? pointsIn(tw.week, id) : 0), 0);
      benchPoints += Math.max(0, best - tw.total);
    }
    benchPoints = roundPoints(benchPoints);

    const index = scores.standings.findIndex((s) => s.teamId === teamId);
    const neighbors = [scores.standings[index - 1], scores.standings[index + 1]].filter((x): x is (typeof scores.standings)[number] => x != null);
    const near = neighbors.sort((a, b) => Math.abs(a.total - row.total) - Math.abs(b.total - row.total))[0];
    const rival = near ? { teamId: near.teamId, gap: roundPoints(Math.abs(near.total - row.total)) } : null;
    const moveCount = Number(moves?.n ?? 0);
    const final = weeks.every((w) => w.closed);
    const leagueAverage = roundPoints(scores.standings.reduce((sum, s) => sum + s.total, 0) / Math.max(1, teamsCount));

    let persona: WrappedResponse['persona'];
    if (row.rank === 1) persona = final ? { emoji: '👑', title: 'The Champion', line: 'Top of the gallery. Frame this one.' } : { emoji: '👑', title: 'The Frontrunner', line: 'Everyone else is chasing you.' };
    else if (row.rank === teamsCount && teamsCount > 2) persona = { emoji: '🐢', title: 'The Long Game', line: 'Slow and steady. Very, very steady.' };
    else if (row.total > 0 && benchPoints > row.total * 0.2) persona = { emoji: '🪑', title: 'The Bench Hoarder', line: 'Your best points were sitting right there.' };
    else if (moveCount >= 6) persona = { emoji: '🔧', title: 'The Tinkerer', line: 'Never met a waiver wire you didn’t like.' };
    else if (moveCount === 0) persona = { emoji: '🧘', title: 'Set It & Forget It', line: 'Drafted a team and let it ride.' };
    else if (row.total >= leagueAverage) persona = { emoji: '🎨', title: 'The Artist', line: 'A steady hand and a good eye.' };
    else persona = { emoji: '🖌️', title: 'The Work in Progress', line: 'Every masterpiece starts as a sketch.' };

    const used: Record<string, PlayerInfo> = {};
    for (const id of [mvp?.playerId, firstPick?.playerId, gem?.playerId]) if (id && players.has(id)) used[id] = players.get(id)!;
    return {
      leagueName: league.name,
      season: league.season,
      teamId,
      final,
      weeksPlayed: started.length,
      rank: row.rank,
      teams: teamsCount,
      total: row.total,
      leagueAverage,
      bestWeek,
      worstWeek,
      mvp,
      firstPick,
      gem,
      benchPoints,
      moves: moveCount,
      rival,
      persona,
      players: used,
    };
  }

  /** A week in review (default: the latest week that has started). */
  async recap(leagueId: string, requested?: number): Promise<RecapResponse> {
    const league = await this.league(leagueId);
    const scores = await this.scores(leagueId);
    const started = scores.weeks.filter((w) => w.locked);
    if (started.length === 0) throw conflict('The first week hasn’t started yet, so there’s nothing to recap.');
    const pick = requested != null ? started.find((w) => w.week === requested) : started[started.length - 1];
    if (!pick) throw badRequest('That week hasn’t started yet.');
    const week = pick.week;
    const allWeeks = await this.weeks(league);
    const info = allWeeks.find((w) => w.week === week)!;

    const rows = scores.teamWeeks.filter((tw) => tw.week === week);
    const through = (upTo: number) => {
      const totals = new Map<number, number>();
      for (const tw of scores.teamWeeks) if (tw.week <= upTo) totals.set(tw.teamId, (totals.get(tw.teamId) ?? 0) + tw.total);
      const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
      const rank = new Map<number, number>();
      sorted.forEach(([id, total], i) => rank.set(id, i > 0 && sorted[i - 1]![1] === total ? rank.get(sorted[i - 1]![0])! : i + 1));
      return { totals, rank };
    };
    const after = through(week);
    const firstWeek = started[0]!.week;
    const before = week > firstWeek ? through(week - 1) : null;
    const teams = rows
      .map((r) => ({
        teamId: r.teamId,
        points: r.total,
        total: roundPoints(after.totals.get(r.teamId) ?? 0),
        rank: after.rank.get(r.teamId) ?? 0,
        prevRank: before ? (before.rank.get(r.teamId) ?? null) : null,
      }))
      .sort((a, b) => b.points - a.points);

    // Best starter.
    let mvp: RecapResponse['mvp'] = null;
    for (const r of rows) {
      for (const st of r.starters) {
        if (st.playerId && (!mvp || st.points > mvp.points)) mvp = { teamId: r.teamId, playerId: st.playerId, points: st.points };
      }
    }
    if (mvp && mvp.points <= 0) mvp = null;

    // Bench blunder: a bench player who could have played a slot and outscored its starter.
    const players = await this.playersOrEmpty();
    const { stats } = await this.lockedWeekStats(league, allWeeks);
    const scoring = this.scoring(league);
    const rosters = await this.leagueRosters(leagueId);
    let benchBlunder: RecapResponse['benchBlunder'] = null;
    for (const r of rows) {
      const starters = new Set(r.starters.map((s) => s.playerId).filter((x): x is string => x != null));
      for (const b of rosters.get(r.teamId) ?? []) {
        if (starters.has(b.player_id)) continue;
        const bp = players.get(b.player_id);
        const benchPoints = roundPoints(computePoints(stats.get(week)?.[b.player_id], scoring, bp?.positions ?? []));
        for (const st of r.starters) {
          if (!st.playerId || !isEligibleForSlot(st.slot, bp?.positions ?? [])) continue;
          const lost = benchPoints - st.points;
          if (lost > 0 && (!benchBlunder || lost > benchBlunder.benchPoints - benchBlunder.starterPoints)) {
            benchBlunder = { teamId: r.teamId, benchId: b.player_id, benchPoints, starterId: st.playerId, starterPoints: st.points };
          }
        }
      }
    }

    let closest: RecapResponse['closest'] = null;
    for (let i = 1; i < teams.length; i++) {
      const gap = roundPoints(teams[i - 1]!.points - teams[i]!.points);
      if (!closest || gap < closest.gap) closest = { teamIds: [teams[i - 1]!.teamId, teams[i]!.teamId], gap };
    }

    let riser: RecapResponse['riser'] = null;
    for (const t of teams) {
      if (t.prevRank == null || t.prevRank <= t.rank) continue;
      if (!riser || t.prevRank - t.rank > riser.from - riser.to) riser = { teamId: t.teamId, from: t.prevRank, to: t.rank };
    }

    // Awards and alerts, worded once for the recap card and the chat post.
    const teamName = new Map((await this.teams(leagueId)).map((t) => [t.id, t.name]));
    const nameOf = (id: number) => teamName.get(id) ?? 'A team';
    const playerName = (id: string) => players.get(id)?.name ?? 'Someone';
    const pts = (n: number) => `${roundPoints(n).toFixed(1)}`;
    const weekPoints = (id: string) => roundPoints(computePoints(stats.get(week)?.[id], scoring, players.get(id)?.positions ?? []));
    const awards: RecapAward[] = [];
    const scored = teams.some((t) => t.points !== 0);
    if (scored) {
      const top = teams[0]!;
      awards.push({ key: 'top', emoji: '👑', title: 'Top score', teamId: top.teamId, playerId: null, detail: `${pts(top.points)} pts` });
      if (mvp) awards.push({ key: 'mvp', emoji: '⭐', title: 'MVP', teamId: mvp.teamId, playerId: mvp.playerId, detail: `${playerName(mvp.playerId)}: ${pts(mvp.points)} pts` });
      // Bench warmer: the most points left on the bench (best possible lineup minus the real one).
      let warmer: { teamId: number; left: number } | null = null;
      for (const r of rows) {
        const roster = (rosters.get(r.teamId) ?? []).map((b) => ({ playerId: b.player_id, positions: players.get(b.player_id)?.positions ?? [] }));
        const best = optimalLineup(roster, weekPoints).reduce((sum, id) => sum + (id ? weekPoints(id) : 0), 0);
        const left = roundPoints(best - r.total);
        if (left > 0.05 && (!warmer || left > warmer.left)) warmer = { teamId: r.teamId, left };
      }
      if (warmer) awards.push({ key: 'benchwarmer', emoji: '🪑', title: 'Bench warmer', teamId: warmer.teamId, playerId: null, detail: `${pts(warmer.left)} pts left on the bench` });
      // Bust and boom: starters furthest below and above their projection.
      const proj = await this.projectedPoints(league, week, players);
      let bust: { teamId: number; playerId: string; points: number; proj: number } | null = null;
      let boom: { teamId: number; playerId: string; points: number; proj: number } | null = null;
      for (const r of rows) {
        for (const st of r.starters) {
          const p = st.playerId ? proj.get(st.playerId) : undefined;
          if (!st.playerId || p == null) continue;
          if (p >= 6 && p - st.points >= 6 && (!bust || p - st.points > bust.proj - bust.points)) bust = { teamId: r.teamId, playerId: st.playerId, points: st.points, proj: p };
          if (st.points - p >= 8 && (!boom || st.points - p > boom.points - boom.proj)) boom = { teamId: r.teamId, playerId: st.playerId, points: st.points, proj: p };
        }
      }
      if (boom && boom.playerId !== mvp?.playerId) awards.push({ key: 'boom', emoji: '💥', title: 'Out of nowhere', teamId: boom.teamId, playerId: boom.playerId, detail: `${playerName(boom.playerId)}: ${pts(boom.points)} pts (projected ${pts(boom.proj)})` });
      if (bust) awards.push({ key: 'bust', emoji: '🧊', title: 'Biggest bust', teamId: bust.teamId, playerId: bust.playerId, detail: `${playerName(bust.playerId)}: ${pts(bust.points)} pts (projected ${pts(bust.proj)})` });
      const low = teams[teams.length - 1]!;
      if (teams.length > 2 && low.points < top.points) awards.push({ key: 'low', emoji: '🐌', title: 'Slow week', teamId: low.teamId, playerId: null, detail: `${pts(low.points)} pts. There’s always next week.` });
    }
    // In the NFL postseason: teams with no players left, or one.
    if (scores.alive && scores.alive.phase !== 'regular') {
      for (const [id, c] of Object.entries(scores.alive.counts)) {
        const teamId = Number(id);
        if (c.total === 0) continue;
        if (c.alive === 0) awards.push({ key: 'dead', emoji: '💀', title: 'Dead roster', teamId, playerId: null, detail: `${nameOf(teamId)} has no players left in the playoffs` });
        else if (c.alive === 1) awards.push({ key: 'lifesupport', emoji: '🫀', title: 'Life support', teamId, playerId: null, detail: `${nameOf(teamId)} is down to one player` });
      }
    }

    const used: Record<string, PlayerInfo> = {};
    for (const id of [mvp?.playerId, benchBlunder?.benchId, benchBlunder?.starterId, ...awards.map((a) => a.playerId)]) if (id && players.has(id)) used[id] = players.get(id)!;
    return {
      week,
      label: pick.label,
      final: info.closed && !pick.live,
      weeks: started.map((w) => ({ week: w.week, label: w.label })),
      leagueName: league.name,
      teams,
      mvp,
      benchBlunder,
      closest,
      riser,
      awards,
      players: used,
    };
  }

  async teamDetail(leagueId: string, teamId: number, actor: Actor): Promise<TeamDetail> {
    const league = await this.league(leagueId);
    const team = await this.team(leagueId, teamId);
    const scoring = this.scoring(league);
    const players = await this.playersOrEmpty();
    const { weeks: allWeeks, games } = await this.weeksWithGames(league);
    const { lineups, rosters, weeks } = await this.snapshotLockedWeeks(league, players, allWeeks);
    // Projections for the week lineups are being set for (still open, even if some games have started).
    const next = nextWeek(weeks);
    // While games are on, stats as fresh as the Live page's.
    const anyLive = [...games.values()].some((list) => list?.some((g) => g.state === 'in'));
    const [{ stats }, proj] = await Promise.all([
      this.lockedWeekStats(league, weeks, anyLive ? 60_000 : undefined),
      this.projectedPoints(league, next, players),
    ]);
    const rosterRows = rosters.get(teamId) ?? [];
    const effective = this.effectiveLineups(weeks, this.toEntries(rosterRows, players), lineups.get(teamId) ?? new Map());

    const known: Record<string, PlayerInfo> = {};
    const remember = (id: string | null) => {
      if (id && players.has(id)) known[id] = players.get(id)!;
    };
    const roster: RosterPlayer[] = rosterRows.map((r) => {
      remember(r.player_id);
      const p = players.get(r.player_id);
      return {
        ...(p ?? { id: r.player_id, name: `Player ${r.player_id}`, position: '?', positions: [], team: null, status: null, injury: null, rank: null }),
        acquiredVia: r.acquired_via,
      };
    });

    const views: TeamWeekView[] = weeks.map((w) => {
      const { slots, explicit } = effective.get(w.week)!;
      slots.forEach(remember);
      const weekGames = games.get(w.week) ?? null;
      const everyone = new Set([...rosterRows.map((r) => r.player_id), ...slots.filter((x): x is string => x != null)]);
      const isLocked = w.closed ? () => true : this.lockFor(league, w, weekGames, players);
      const lockedIds = w.locked || weekGames ? [...everyone].filter(isLocked) : [];
      const gamesByTeam = weekGames ? Object.fromEntries(weekGames.flatMap((g) => [[g.home, g], [g.away, g]])) : null;
      const points: Record<string, number> = {};
      const lines: Record<string, string[]> = {};
      if (w.locked) {
        const ids = new Set([...rosterRows.map((r) => r.player_id), ...slots.filter((s): s is string => s != null)]);
        for (const id of ids) {
          points[id] = computePoints(stats.get(w.week)?.[id], scoring, players.get(id)?.positions ?? []);
          const line = gameStatLine(stats.get(w.week)?.[id], players.get(id)?.position ?? '');
          if (line.length) lines[id] = line;
        }
      }
      const total = roundPoints(slots.reduce((s, id) => s + (id ? (points[id] ?? 0) : 0), 0));
      let projected: Record<string, number> | null = null;
      let projectedTotal: number | null = null;
      if (w.week === next && proj.size) {
        projected = {};
        for (const id of new Set([...rosterRows.map((r) => r.player_id), ...slots.filter((x): x is string => x != null)])) {
          projected[id] = proj.get(id) ?? 0;
        }
        projectedTotal = roundPoints(slots.reduce((s, id) => s + (id ? (projected![id] ?? 0) : 0), 0));
      }
      return {
        week: w.week,
        label: w.label,
        locked: w.locked,
        closed: w.closed,
        lockedIds,
        games: gamesByTeam,
        slots,
        explicit,
        points,
        lines,
        total,
        projected,
        projectedTotal,
      };
    });

    return {
      team: this.toTeamSummary(team),
      roster,
      weeks: views,
      canEdit: actor.teamId === teamId || actor.isCommissioner,
      players: known,
    };
  }

  /**
   * Lineup problems for every team in the week lineups are being set for, and when that
   * week's next game kicks off (for the game-day lineup alerts). Null when no week is open.
   */
  async lineupCheck(leagueId: string): Promise<{
    week: number;
    label: string;
    nextKickoff: number | null;
    teams: { teamId: number; problems: (LineupProblem & { swapName: string | null })[] }[];
  } | null> {
    const teams = await this.teams(leagueId);
    const nobody: Actor = { teamId: null, isCommissioner: false };
    const now = this.now().getTime();
    let head: { week: number; label: string; nextKickoff: number | null } | null = null;
    const out: { teamId: number; problems: (LineupProblem & { swapName: string | null })[] }[] = [];
    for (const t of teams) {
      const detail = await this.teamDetail(leagueId, t.id, nobody);
      const view = detail.weeks.find((w) => !w.closed);
      if (!view) return null;
      if (!head) {
        const kickoffs = Object.values(view.games ?? {})
          .filter((g) => g.state === 'pre')
          .map((g) => Date.parse(g.kickoff))
          .filter((ms) => Number.isFinite(ms) && ms > now);
        head = { week: view.week, label: view.label, nextKickoff: kickoffs.length ? Math.min(...kickoffs) : null };
      }
      const problems = lineupProblems({
        slots: view.slots,
        roster: detail.roster.map((p) => p.id),
        players: detail.players,
        games: view.games,
        lockedIds: view.lockedIds,
        projected: view.projected,
      });
      out.push({
        teamId: t.id,
        problems: problems.map((p) => ({ ...p, swapName: p.swapId ? (detail.players[p.swapId]?.name ?? null) : null })),
      });
    }
    return head ? { ...head, teams: out } : null;
  }

  // ------------------------------------------------------------------ NFL playoff picture

  private nflMemo = new Map<number, { at: number; value: Promise<NflCore> }>();

  /** Every NFL game of the season with its score, and the standings worked out from them. */
  private nflCore(season: number): Promise<NflCore> {
    const now = this.now().getTime();
    const memo = this.nflMemo.get(season);
    if (memo && now - memo.at < NFL_MEMO_MS) return memo.value;
    const value = this.loadNflCore(season);
    this.nflMemo.set(season, { at: now, value });
    value.catch(() => this.nflMemo.delete(season));
    return value;
  }

  private async loadNflCore(season: number): Promise<NflCore> {
    const [regular, post] = await Promise.all([
      this.sleeper.getNflSchedule(season, 'regular'),
      this.sleeper.getNflSchedule(season, 'post').catch(() => [] as NflScheduleGame[]),
    ]);
    const all = [...regular.map((g) => ({ ...g, type: 'regular' as const })), ...post.map((g) => ({ ...g, type: 'post' as const }))];
    const byWeek = new Map<string, typeof all>();
    for (const g of all) byWeek.set(`${g.type}:${g.week}`, [...(byWeek.get(`${g.type}:${g.week}`) ?? []), g]);
    const scores = new Map<string, Record<string, number>>();
    await Promise.all(
      [...byWeek.entries()]
        .filter(([, games]) => games.some((g) => g.status !== 'pre_game'))
        .map(async ([key, games]) => {
          const settled = games.every((g) => g.status === 'complete');
          try {
            scores.set(key, await this.sleeper.getNflWeekScores(season, games[0]!.type, games[0]!.week, settled));
          } catch (err) {
            console.error(`NFL scores for ${season} ${key} unavailable:`, (err as Error).message);
          }
        }),
    );
    const games: NflGame[] = all
      .map((g) => {
        const s = g.status === 'pre_game' ? undefined : scores.get(`${g.type}:${g.week}`);
        const homePts = s?.[g.home] ?? null;
        const awayPts = s?.[g.away] ?? null;
        return {
          id: g.id,
          week: g.type === 'post' ? 18 + g.week : g.week,
          date: g.date,
          home: g.home,
          away: g.away,
          status: g.status,
          homePts: homePts != null && awayPts != null ? homePts : null,
          awayPts: homePts != null && awayPts != null ? awayPts : null,
        };
      })
      .sort((a, b) => a.week - b.week || (a.date ?? '').localeCompare(b.date ?? '') || a.id.localeCompare(b.id));
    const current = games.find((g) => !isFinal(g))?.week ?? null;
    return { games, standings: computeStandings(games), week: current, at: this.now().toISOString() };
  }

  /**
   * Who's still playing and how many games each NFL team has left in this league's weeks;
   * null if the NFL schedule can't be loaded.
   */
  async nflOutlook(league: LeagueRow): Promise<{
    phase: NflStandingsResult['phase'];
    marks: Record<string, PlayoffMark>;
    gamesLeft: Record<string, number>;
    /** Each NFL team: clinched a playoff spot, in one, in the hunt, or out. */
    standing: Record<string, Exclude<PlayoffFilter, '' | 'playoffs'>>;
  } | null> {
    try {
      const core = await this.nflCore(league.season);
      const { phase } = core.standings;
      const standing: Record<string, Exclude<PlayoffFilter, '' | 'playoffs'>> = {};
      for (const r of core.standings.conferences.flatMap((c) => c.rows)) {
        standing[r.team] =
          phase === 'regular'
            ? r.clinch === 'e' || r.status === 'out'
              ? 'out'
              : r.clinch
                ? 'clinched'
                : r.status === 'hunt'
                  ? 'hunt'
                  : 'in'
            : r.alive
              ? 'clinched'
              : 'out';
      }
      return {
        phase: core.standings.phase,
        standing,
        marks: core.standings.marks,
        gamesLeft: expectedGamesLeft(core.games, core.standings, league.start_week),
      };
    } catch {
      return null;
    }
  }

  /**
   * NFL teams knocked out (eliminated from contention in the regular season, or out of the
   * playoffs), and each team's rostered players on them, for the knockout alerts.
   */
  async knockouts(leagueId: string): Promise<{
    season: number;
    phase: NflStandingsResult['phase'];
    out: string[];
    teams: { teamId: number; hit: { nfl: string; players: string[] }[]; alive: number; total: number }[];
  } | null> {
    const league = await this.league(leagueId);
    if (league.draft_status !== 'complete') return null;
    let core: NflCore;
    try {
      core = await this.nflCore(league.season);
    } catch {
      return null;
    }
    const { phase, conferences, marks } = core.standings;
    if (phase === 'done') return null;
    const out = conferences
      .flatMap((c) => c.rows)
      .filter((r) => (phase === 'regular' ? r.clinch === 'e' : r.alive === false))
      .map((r) => r.team);
    const [teams, rosters, players] = await Promise.all([this.teams(leagueId), this.leagueRosters(leagueId), this.playersOrEmpty()]);
    return {
      season: league.season,
      phase,
      out,
      teams: teams.map((t) => {
        const roster = rosters.get(t.id) ?? [];
        const hit = out
          .map((nfl) => ({
            nfl,
            players: roster.filter((r) => players.get(r.player_id)?.team === nfl).map((r) => players.get(r.player_id)?.name ?? r.player_id),
          }))
          .filter((h) => h.players.length > 0);
        return { teamId: t.id, hit, alive: roster.filter((r) => teamAlive(players.get(r.player_id)?.team, marks)).length, total: roster.length };
      }),
    };
  }

  /** NFL teams in playoff position (or still alive); empty if Sleeper can't be reached. */
  async nflMarks(season: number): Promise<Record<string, PlayoffMark>> {
    try {
      return (await this.nflCore(season)).standings.marks;
    } catch {
      return {};
    }
  }

  /** ESPN headlines about a player (a team defense gets its team's news). */
  async playerNews(leagueId: string, playerId: string): Promise<NewsFeed> {
    await this.league(leagueId);
    if (isNflTeam(playerId)) return this.espn.teamNews(playerId);
    const [profile, players] = await Promise.all([this.sleeper.getPlayerProfile(playerId).catch(() => null), this.playersOrEmpty()]);
    const player = players.get(playerId);
    // Sleeper only knows ESPN's id for some players; otherwise look the player up on ESPN's roster.
    const espnId = profile?.espnId ?? (player?.team ? await this.espn.findPlayerId(player.team, player.name) : null);
    return espnId ? this.espn.playerNews(espnId) : { items: [], moreUrl: null };
  }

  /** ESPN headlines about an NFL team. */
  async nflTeamNews(leagueId: string, abbr: string): Promise<NewsFeed> {
    await this.league(leagueId);
    if (!isNflTeam(abbr)) throw notFound('Unknown NFL team.');
    return this.espn.teamNews(abbr);
  }

  async nflStandings(leagueId: string, myTeamId: number | null): Promise<NflStandings> {
    const league = await this.league(leagueId);
    const core = await this.nflCore(league.season);
    const mine: Record<string, number> = {};
    if (myTeamId != null) {
      const [roster, players] = await Promise.all([this.teamRoster(myTeamId), this.playersOrEmpty()]);
      for (const r of roster) {
        const team = players.get(r.player_id)?.team;
        if (team) mine[team] = (mine[team] ?? 0) + 1;
      }
    }
    return {
      season: league.season,
      phase: core.standings.phase,
      week: core.week,
      weekLabel: core.week != null ? weekLabel(core.week) : null,
      conferences: core.standings.conferences,
      marks: core.standings.marks,
      postGames: core.games.filter((g) => g.week >= 19),
      mine,
      updatedAt: core.at,
    };
  }

  /** One NFL team: schedule and results, depth chart, season stats and injuries. */
  async nflTeam(leagueId: string, abbr: string): Promise<NflTeamDetail> {
    const league = await this.league(leagueId);
    if (!isNflTeam(abbr)) throw notFound('Unknown NFL team.');
    const [core, players, seasonStats, ownerRows] = await Promise.all([
      this.nflCore(league.season),
      this.playersOrEmpty(),
      this.sleeper.getNflSeasonStats(league.season).catch(() => ({}) as Record<string, SeasonLine>),
      this.db.query<{ player_id: string; team_id: number }>('SELECT player_id, team_id FROM roster_players WHERE league_id = $1', [leagueId]),
    ]);
    const rows = core.standings.conferences.flatMap((c) => c.rows);
    const row = rows.find((r) => r.team === abbr)!;
    const recordOf = new Map(rows.map((r) => [r.team, fmtRecord(r.record)]));

    // Schedule, with the bye week in its place.
    const mineGames = core.games.filter((g) => g.home === abbr || g.away === abbr);
    const schedule: NflScheduleItem[] = mineGames.map((g) => {
      const home = g.home === abbr;
      const teamPts = home ? g.homePts : g.awayPts;
      const oppPts = home ? g.awayPts : g.homePts;
      const final = isFinal(g);
      return {
        week: g.week,
        label: weekLabel(g.week),
        date: g.date,
        opponent: home ? g.away : g.home,
        home,
        status: g.status,
        teamPts,
        oppPts,
        result: final ? (teamPts! > oppPts! ? 'W' : teamPts! < oppPts! ? 'L' : 'T') : null,
        oppRecord: recordOf.get(home ? g.away : g.home) ?? null,
      };
    });
    const regularWeeks = new Set(mineGames.filter((g) => g.week <= 18).map((g) => g.week));
    if (regularWeeks.size > 0) {
      for (let w = 1; w <= 18; w++) {
        if (!regularWeeks.has(w) && core.games.some((g) => g.week === w)) {
          schedule.push({ week: w, label: weekLabel(w), date: null, opponent: null, home: false, status: 'bye', teamPts: null, oppPts: null, result: null, oppRecord: null });
        }
      }
    }
    schedule.sort((a, b) => a.week - b.week);

    const roster = [...players.values()].filter((p) => p.team === abbr && p.position !== 'DEF');
    const profiles = new Map(
      await Promise.all(roster.map(async (p) => [p.id, await this.sleeper.getPlayerProfile(p.id).catch(() => null)] as const)),
    );

    // Depth chart: one row per position (three receiver spots), up to three deep.
    const groups = new Map<string, { player: PlayerInfo; order: number; age: number | null }[]>();
    for (const p of roster) {
      const m = /^([A-Z]+?)(\d+)$/.exec(profiles.get(p.id)?.depthChart ?? '');
      if (!m) continue;
      const pos = m[1] === 'PK' ? 'K' : m[1]!;
      groups.set(pos, [...(groups.get(pos) ?? []), { player: p, order: Number(m[2]), age: profiles.get(p.id)?.age ?? null }]);
    }
    for (const list of groups.values()) list.sort((a, b) => a.order - b.order);
    const wrGroups = ['LWR', 'RWR', 'SWR', 'WR']
      .filter((g) => groups.get(g)?.length)
      .sort((a, b) => groups.get(a)![0]!.order - groups.get(b)![0]!.order)
      .slice(0, 3);
    const depth: NflDepthSlot[] = [
      ['QB', 'QB'],
      ['RB', 'RB'],
      ...wrGroups.map((g, i) => [`WR${i + 1}`, g] as [string, string]),
      ['TE', 'TE'],
      ['K', 'K'],
    ]
      .filter(([, key]) => groups.get(key)?.length)
      .map(([slot, key]) => ({ slot, players: groups.get(key)!.slice(0, 3) }));

    // Season stats.
    const line = (p: PlayerInfo) => seasonStats[p.id] ?? {};
    const n = (v: number | undefined) => String(Math.round(v ?? 0));
    const avg = (a: number | undefined, b: number | undefined) => (b ? ((a ?? 0) / b).toFixed(1) : '0.0');
    const pctStr = (a: number | undefined, b: number | undefined) => (b ? (((a ?? 0) / b) * 100).toFixed(1) : '0.0');
    const table = (
      key: NflStatTable['key'],
      title: string,
      columns: string[],
      has: (s: SeasonLine) => boolean,
      sortBy: (s: SeasonLine) => number,
      values: (s: SeasonLine) => string[],
    ): NflStatTable => ({
      key,
      title,
      columns,
      rows: roster
        .filter((p) => has(line(p)))
        .sort((a, b) => sortBy(line(b)) - sortBy(line(a)))
        .map((p) => ({ player: p, values: values(line(p)) })),
    });
    const stats = [
      table('passing', 'Passing', ['GP', 'CMP', 'ATT', 'CMP%', 'YDS', 'TD', 'INT'], (s) => (s.pass_att ?? 0) > 0, (s) => s.pass_yd ?? 0, (s) => [
        n(s.gp), n(s.pass_cmp), n(s.pass_att), pctStr(s.pass_cmp, s.pass_att), n(s.pass_yd), n(s.pass_td), n(s.pass_int),
      ]),
      table('rushing', 'Rushing', ['GP', 'CAR', 'YDS', 'AVG', 'TD', 'LNG'], (s) => (s.rush_att ?? 0) > 0, (s) => s.rush_yd ?? 0, (s) => [
        n(s.gp), n(s.rush_att), n(s.rush_yd), avg(s.rush_yd, s.rush_att), n(s.rush_td), n(s.rush_lng),
      ]),
      table('receiving', 'Receiving', ['GP', 'REC', 'TGT', 'YDS', 'AVG', 'TD'], (s) => (s.rec_tgt ?? 0) > 0 || (s.rec ?? 0) > 0, (s) => s.rec_yd ?? 0, (s) => [
        n(s.gp), n(s.rec), n(s.rec_tgt), n(s.rec_yd), avg(s.rec_yd, s.rec), n(s.rec_td),
      ]),
      table('kicking', 'Kicking', ['GP', 'FGM', 'FGA', 'FG%', 'LNG', 'XPM'], (s) => (s.fga ?? 0) > 0 || (s.xpa ?? 0) > 0, (s) => s.fgm ?? 0, (s) => [
        n(s.gp), n(s.fgm), n(s.fga), pctStr(s.fgm, s.fga), n(s.fgm_lng), n(s.xpm),
      ]),
    ].filter((t) => t.rows.length > 0);

    // Injury report, most serious first.
    const severity = (s: string) => ({ IR: 0, PUP: 1, Sus: 2, Out: 3, Doubtful: 4, Questionable: 5 })[s] ?? 6;
    const injuries: NflInjury[] = roster
      .filter((p) => p.injury)
      .map((p) => {
        const prof = profiles.get(p.id);
        return {
          player: p,
          status: p.injury!,
          bodyPart: prof?.injuryBodyPart ?? null,
          notes: prof?.injuryNotes ?? null,
          practice: prof?.practice ?? null,
          since: prof?.injuryStartDate ?? null,
        };
      })
      .sort((a, b) => severity(a.status) - severity(b.status) || (a.player.rank ?? 1e9) - (b.player.rank ?? 1e9));

    const ids = new Set(roster.map((p) => p.id));
    return {
      team: abbr,
      row,
      mark: core.standings.marks[abbr] ?? null,
      phase: core.standings.phase,
      schedule,
      depth,
      stats,
      injuries,
      owners: Object.fromEntries(ownerRows.filter((r) => ids.has(r.player_id)).map((r) => [r.player_id, r.team_id])),
    };
  }
}

/** Standings are worked out at most every few minutes per server instance. */
const NFL_MEMO_MS = 3 * 60_000;

interface NflCore {
  games: NflGame[];
  standings: NflStandingsResult;
  week: number | null;
  at: string;
}

/** "3h 45m", "45m", "1d 2h": how long until a deadline. */
function fmtSpan(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/** The team whose waiver turn it is, or null once everyone has gone. */
function waiverTurnTeam(row: WaiverRow): number | null {
  if (row.closed_at != null) return null;
  return (JSON.parse(row.order_json) as number[])[row.turn] ?? null;
}

/** Sleeper injury statuses that mean a player won't play; autopick skips them. */
const UNAVAILABLE = new Set(['IR', 'Out', 'PUP', 'Sus', 'NA', 'DNR']);

/** The next week whose lineups haven't locked yet (null once the Super Bowl locks). */
/** Game day's default week: one under way, else one that ended in the last day and a half, else the next. */
function liveWeek(weeks: WeekInfo[], now: number): WeekInfo | undefined {
  const underway = weeks.find((w) => w.locked && !w.closed);
  if (underway) return underway;
  const last = [...weeks].reverse().find((w) => w.locked);
  const lastEnd = last ? Date.parse(last.closeAt ?? last.lockAt ?? '') : NaN;
  if (last && Number.isFinite(lastEnd) && now < lastEnd + 36 * 3_600_000) return last;
  return weeks.find((w) => !w.closed) ?? last ?? weeks[0];
}

/** The week lineups are being set for: the first one still open (some games may have started). */
function nextWeek(weeks: WeekInfo[]): number | null {
  return weeks.find((w) => !w.closed)?.week ?? null;
}
