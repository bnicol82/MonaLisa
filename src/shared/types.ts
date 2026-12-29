/** Shapes shared by the API and the web client. */
import type { ScoringSettings } from './scoring.js';

import type { WaiverSettings } from './waivers.js';
import type { Conference } from './nfl.js';
import type { NflGame, NflPhase, NflStandingRow, PlayoffMark } from './standings.js';
import type { DraftReportCore } from './report.js';
import type { TradeMode, TradeStatus } from './trades.js';
import type { SeasonAwards } from './history.js';
import type { LeagueTransaction } from './transactions.js';

export interface PlayerInfo {
  id: string;
  name: string;
  position: string;
  positions: string[];
  team: string | null;
  status: string | null;
  injury: string | null;
  rank: number | null;
}

export interface TeamSummary {
  id: number;
  name: string;
  managerName: string;
  /** Sleeper avatar id (imported leagues). */
  avatar: string | null;
  /** How the logo is drawn: initials, an emoji, an uploaded photo, or the Sleeper avatar. */
  logo: 'initials' | 'emoji' | 'photo' | 'sleeper';
  /** The chosen logo as stored ('auto' picks the Sleeper avatar if there is one, else initials). */
  logoChoice: 'auto' | 'initials' | 'emoji' | 'photo' | 'sleeper';
  emoji: string | null;
  /** The uploaded photo, if any (kept even while another logo is chosen). */
  photoUrl: string | null;
  /** Team color (palette id from shared/profile.ts); null = picked from the name. */
  color: string | null;
  motto: string | null;
  isCommissioner: boolean;
  /** A co-commissioner: helps run the league with the commissioner's powers. */
  isCoCommissioner: boolean;
  /** Someone owns the team: it has a team PIN or belongs to an account. */
  claimed: boolean;
  /** The team belongs to a Mona Lisa account, and signs in only through it. */
  hasAccount: boolean;
  draftSlot: number | null;
  sleeperUserId: string | null;
}

export interface WeekInfo {
  week: number;
  label: string;
  short: string;
  /** When the week starts: the first players lock (the first kickoff, or the league's week lock time). */
  lockAt: string | null;
  /** The week has started: its lineups score. */
  locked: boolean;
  /** When the last players lock (the last kickoff); lineups can change until then. */
  closeAt: string | null;
  closed: boolean;
  /** The next kickoff from now while the week is under way (game-time locks), else null. */
  nextLockAt: string | null;
  /** The league's own lock time for the week (used when lineups lock all at once). */
  weekLockAt: string | null;
}

/** One NFL game's kickoff and live status, from ESPN's scoreboard (team codes as Sleeper writes them). */
export interface GameStatus {
  id: string;
  week: number;
  kickoff: string;
  state: 'pre' | 'in' | 'post';
  /** ESPN's short status: "Final", "Halftime", "5:32 - 3rd"… */
  detail: string;
  /** Share of the game still to play: 1 before kickoff, 0 when it's over. */
  remaining: number;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
}

/** How lineups lock: each player at his game's kickoff, or everyone at the week's lock time. */
export type LockMode = 'game' | 'week';

export type DraftStatus = 'pre' | 'drafting' | 'complete';

export interface LeagueDetail {
  id: string;
  name: string;
  season: number;
  startWeek: number;
  maxTeams: number;
  benchSlots: number;
  benchAuto: boolean;
  rosterSize: number;
  scoring: ScoringSettings;
  scoringSource: string;
  sleeperLeagueId: string | null;
  inviteCode: string | null; // only shown to league members
  allowFreeAgency: boolean;
  draftStatus: DraftStatus;
  teams: TeamSummary[];
  weeks: WeekInfo[];
  currentWeek: number | null; // first week whose lineups can still change, or null after the Super Bowl
  lockMode: LockMode;
  /** When the draft starts by itself, if the commissioner scheduled it. */
  draftAt: string | null;
  myTeamId: number | null;
  /** I run the league: the commissioner or a co-commissioner. */
  isCommissioner: boolean;
  /** I'm the commissioner (not a co-commissioner): I can name co-commissioners. */
  isHeadCommissioner: boolean;
  waivers: WaiverSummary;
  tradeMode: TradeMode;
  /** Trades waiting on me: offers to answer, trades to review or vote on. */
  tradesWaiting: number;
  /** Next season's league, once the commissioner has started it ("run it back"). */
  nextLeagueId: string | null;
  /** Last season's league, when this one was started with "run it back". */
  previousLeagueId: string | null;
}

/** Enough about waivers for badges and callouts on every page. */
export interface WaiverSummary {
  mode: 'waivers' | 'open' | 'off';
  open: boolean;
  week: number | null;
  onClockTeamId: number | null;
  /** The turn number in this week's order (for alerts), null when closed. */
  turn: number | null;
  nextOpenAt: string | null;
}

export interface WaiverTurnResult {
  teamId: number;
  outcome: 'pick' | 'pass' | 'skip' | 'timeout';
  at: string;
  playerId?: string | null;
  /** Who a pick dropped: null if nobody, left out if there's no record of it. Filled in for the waiver card. */
  dropPlayerId?: string | null;
}

export interface WaiverPeriodView {
  /** The week these pickups are for (they happen after the previous week's games). */
  week: number;
  label: string;
  /** Turn order (team ids), worst season total first; repeated for each round. */
  order: number[];
  /**
   * Each turn's time slot, fixed when waivers open (same index as `order`): whole turns during
   * the day, the next group starting the following morning. Passing early doesn't move them.
   */
  slots: { start: string; end: string }[];
  turn: number;
  onClockTeamId: number | null;
  turnStartedAt: string;
  deadline: string | null;
  /** Time left on the current turn, counting only the daily hours. */
  leftMs: number | null;
  clockRunning: boolean;
  resumesAt: string | null;
  results: WaiverTurnResult[];
  openedAt: string;
  closedAt: string | null;
}

export interface WaiverState {
  mode: 'waivers' | 'open' | 'off';
  settings: WaiverSettings;
  period: WaiverPeriodView | null;
  nextOpenAt: string | null;
  players: Record<string, PlayerInfo>;
}

/** The league's adds, drops and trades, newest first. */
export interface TransactionsResponse {
  transactions: LeagueTransaction[];
  players: Record<string, PlayerInfo>;
}

/** A queued waiver claim: add this player (dropping that one), tried the moment the team's turn starts. */
export interface WaiverClaim {
  id: number;
  add: PlayerInfo;
  drop: PlayerInfo | null;
}

export const MAX_WAIVER_CLAIMS = 10;

/** A direct message between two teams in a league. */
export interface DirectMessage {
  id: number;
  fromTeamId: number;
  /** May be empty when a photo is sent without a caption. */
  body: string;
  createdAt: string;
  /** A photo sent with the message (only the two teams can open it). */
  photo?: { url: string; width: number; height: number } | null;
}

/** A conversation with one other team: the latest message and how many are unread. */
export interface DmThread {
  teamId: number;
  last: DirectMessage | null;
  unread: number;
}

export interface DmInbox {
  threads: DmThread[];
  unread: number;
}

export interface StarterScore {
  slot: number;
  playerId: string | null;
  points: number;
  /** His box score that week ("10 CAR, 30 YD, 1 TD", "3/4 REC, 22 YD"), once he has one. */
  line?: string[];
}

export interface TeamWeekScore {
  teamId: number;
  week: number;
  total: number;
  starters: StarterScore[];
}

export interface StandingsRow {
  teamId: number;
  rank: number;
  total: number;
  weeks: Record<number, number>;
}

/** A league at a glance for the home page: your place, season total and this week. */
export interface LeagueGlance {
  draftStatus: 'pre' | 'drafting' | 'complete';
  draftAt: string | null;
  rank: number | null;
  teams: number;
  total: number | null;
  /** Points behind first place (0 when leading). */
  behind: number | null;
  /** The week being played now, or the last one played. */
  week: { label: string; points: number; live: boolean; final: boolean } | null;
}

export interface ScoresResponse {
  standings: StandingsRow[];
  /** Each team's projected points for the next week to lock (Sleeper projections, league scoring). */
  projected: { week: number; totals: Record<number, number> } | null;
  weeks: { week: number; label: string; locked: boolean; live: boolean }[];
  teamWeeks: TeamWeekScore[];
  /**
   * Players still playing on each team: in the postseason, players whose NFL team is alive;
   * before it, players on teams in playoff position. Null before the draft or without NFL data.
   */
  alive: { phase: 'regular' | 'post' | 'done'; counts: Record<number, { alive: number; total: number }> } | null;
  players: Record<string, PlayerInfo>;
  warnings: string[];
  updatedAt: string;
}

/** One week in review, for the shareable recap card. */
export interface RecapResponse {
  week: number;
  label: string;
  /** All the week's games are over and its points are final. */
  final: boolean;
  /** Weeks that have started, for the week picker. */
  weeks: { week: number; label: string }[];
  leagueName: string;
  /** Every team, best week first. `rank` / `prevRank` are season standings after / before this week. */
  teams: { teamId: number; points: number; total: number; rank: number; prevRank: number | null }[];
  /** The week's best starter. */
  mvp: { teamId: number; playerId: string; points: number } | null;
  /** The bench player who outscored a starter in his slot by the most. */
  benchBlunder: { teamId: number; benchId: string; benchPoints: number; starterId: string; starterPoints: number } | null;
  /** The two teams with the closest scores this week. */
  closest: { teamIds: [number, number]; gap: number } | null;
  /** The biggest climb in the standings. */
  riser: { teamId: number; from: number; to: number } | null;
  /** The week's awards and alerts, with their wording, for the recap card and the chat post. */
  awards: RecapAward[];
  players: Record<string, PlayerInfo>;
}

export type RecapAwardKey = 'top' | 'mvp' | 'benchwarmer' | 'bust' | 'boom' | 'low' | 'dead' | 'lifesupport';

export interface RecapAward {
  key: RecapAwardKey;
  emoji: string;
  title: string;
  teamId: number;
  playerId: string | null;
  /** One line: "31.4 pts for The Smiling Sfumatos". */
  detail: string;
}

export interface RosterPlayer extends PlayerInfo {
  acquiredVia: string;
}

export interface TeamWeekView {
  week: number;
  label: string;
  /** The week has started (it scores). */
  locked: boolean;
  /** Lineup changes are over for the week. */
  closed: boolean;
  /** Roster and lineup players whose games have started (they can't move). */
  lockedIds: string[];
  /** This week's NFL game for each team that plays, by team code (weeks near today only). */
  games: Record<string, GameStatus> | null;
  slots: (string | null)[];
  explicit: boolean; // false = carried over from an earlier week
  points: Record<string, number>; // every roster/lineup player's points that week
  /** Box scores behind those points, for players who have one (see shared/statline.ts). */
  lines: Record<string, string[]>;
  total: number;
  /** Projected points for roster/lineup players, for the week lineups are being set for; null otherwise. */
  projected: Record<string, number> | null;
  projectedTotal: number | null;
}

/** Where a starter's game stands this week. `bye` = his team has no game (bye week or eliminated). */
export type LiveState = 'pre' | 'in' | 'post' | 'bye' | 'unknown';

export interface LiveStarter {
  slot: number;
  playerId: string | null;
  points: number;
  /** His full-game projection, or null when there isn't one. */
  projection: number | null;
  /** Points so far plus his projection for the part of his game still to play. */
  projected: number;
  state: LiveState;
  /** His box score so far ("10 CAR, 30 YD, 1 TD", "3/4 REC, 22 YD"), once he has one. */
  line?: string[];
}

export interface LiveTeam {
  teamId: number;
  points: number;
  projected: number;
  /** Season total before this week. */
  before: number;
  toPlay: number;
  playing: number;
  done: number;
  starters: LiveStarter[];
}

/** One week's live scoreboard: every team's starters, points so far and projected finals. */
export interface LiveResponse {
  week: number;
  label: string;
  locked: boolean;
  closed: boolean;
  teams: LiveTeam[];
  /** The week's NFL games (empty when the schedule isn't available). */
  games: GameStatus[];
  players: Record<string, PlayerInfo>;
  hasProjections: boolean;
  warnings: string[];
  updatedAt: string;
  /** Suggested seconds until the next refresh: short while games are on. */
  refreshIn: number;
}

export interface TeamDetail {
  team: TeamSummary;
  roster: RosterPlayer[];
  weeks: TeamWeekView[];
  canEdit: boolean;
  players: Record<string, PlayerInfo>;
}

export interface DraftState {
  status: DraftStatus;
  rounds: number;
  order: number[]; // team ids in round-1 order
  /** `auto` marks picks the app made because the manager's clock ran out. */
  picks: { pickNo: number; round: number; teamId: number; playerId: string; madeAt: string; auto: boolean }[];
  onClock: { pickNo: number; round: number; teamId: number } | null;
  players: Record<string, PlayerInfo>;
  /** Seconds per pick, or null for no clock. */
  pickSeconds: number | null;
  /** The commissioner paused the draft: no picks, and the clock is frozen. */
  paused: boolean;
  /** Time left on the current pick, in ms (frozen while paused); null without a clock. */
  clockLeftMs: number | null;
  /** When the draft starts by itself (before it starts), or null. */
  scheduledAt: string | null;
  /** Slow drafts: the clock only runs between these hours (null = around the clock). */
  clockWindow: { dayStartHour: number; dayEndHour: number; timeZone: string } | null;
  /** The pick clock is ticking right now (not paused, not overnight). */
  clockRunning: boolean;
  /** Overnight: when the clock starts again. */
  clockResumesAt: string | null;
  /** When the current pick runs out, counting the overnight pause. */
  pickDueAt: string | null;
  /** Teams whose manager has the draft room open right now. */
  present: number[];
}

/** The draft report card: grades, and the steals and reaches (see shared/report.ts). */
export interface DraftReport extends DraftReportCore {
  createdAt: string;
  players: Record<string, PlayerInfo>;
}

/** A manager's draft queue: the players they want, best first (taken players drop off). */
export interface DraftQueue {
  playerIds: string[];
  players: Record<string, PlayerInfo>;
}

export interface SleeperLeagueSummary {
  leagueId: string;
  name: string;
  season: string;
  status: string;
  totalRosters: number;
  avatar: string | null;
}

export interface SleeperLeaguePreview extends SleeperLeagueSummary {
  scoring: ScoringSettings;
  rosterPositions: string[];
  settings: Record<string, unknown>;
  members: { userId: string; displayName: string; teamName: string | null; avatar: string | null; rosterPlayerIds: string[] }[];
}

/** A player in search results: who owns them, and their projection for the next week to lock. */
export interface SearchPlayer extends PlayerInfo {
  teamId: number | null;
  proj: number | null;
  /** Expected games left for his NFL team in the league's weeks (null without the NFL schedule). */
  games: number | null;
  /** Projected points per game × expected games left (null without both). */
  total?: number | null;
}

/** Player list filters by where the player's NFL team stands. */
export type PlayoffFilter = '' | 'playoffs' | 'clinched' | 'in' | 'hunt' | 'out';
export type PlayerSort = 'proj' | 'total' | 'rank' | 'seed' | 'games';

/** Status and bio details from Sleeper's player data (free, refreshed daily). */
export interface PlayerProfile {
  number: number | null;
  age: number | null;
  yearsExp: number | null;
  college: string | null;
  heightIn: number | null;
  weightLb: number | null;
  injuryBodyPart: string | null;
  injuryNotes: string | null;
  injuryStartDate: string | null;
  practice: string | null; // e.g. "Limited", "DNP"
  depthChart: string | null; // e.g. "RB1", "SWR2"
  newsUpdated: number | null; // epoch ms of Sleeper's last status update
  espnId: string | null;
}

/** Sleeper-wide adds/drops in the last 24 hours, when the player is among the most moved. */
export interface PlayerTrend {
  adds: number | null;
  drops: number | null;
}

export interface PlayerDetail {
  player: PlayerInfo;
  teamId: number | null; // the league team that rosters them
  weeks: { week: number; label: string; locked: boolean; points: number | null; projected: number | null }[];
  profile: PlayerProfile | null;
  trend: PlayerTrend;
}

export interface TrendingPlayer {
  player: PlayerInfo;
  count: number;
  teamId: number | null;
}

export interface TrendingResponse {
  adds: TrendingPlayer[];
  drops: TrendingPlayer[];
}

/** What a chat message's picture is: KLIPY media, or a meme made in the app. */
export type MediaKind = 'gif' | 'meme' | 'clip' | 'sticker' | 'custom';

/** A picture or clip in a chat message (named for GIFs, which came first). */
export interface ChatGif {
  /** KLIPY's slug, or the meme's image id. */
  id: string;
  /** On KLIPY's servers (clips are MP4 video), or this app's own (`custom` memes). Messages from before KLIPY may hold older GIF links. */
  url: string;
  width: number;
  height: number;
  title: string;
  /** Missing on messages from before KLIPY (they're GIFs). */
  kind?: MediaKind;
  /** A still or small animated preview (clips show it until they play). */
  previewUrl?: string | null;
}

export interface ChatPoll {
  options: string[];
  /** Option index → team ids that picked it. */
  votes: Record<number, number[]>;
}

export interface ChatMessage {
  id: number;
  teamId: number | null; // null once the author's team has been removed
  /** Text; @mentions are written <@12> (a team id) or <@all>. */
  body: string;
  createdAt: string;
  reactions: Record<string, number[]>; // emoji → team ids
  gif: ChatGif | null;
  /** A poll: `body` is the question. */
  poll: ChatPoll | null;
  /** Posted by Mona Lisa when a week's games are final: that week's recap. */
  awards: RecapResponse | null;
  /** Posted by Mona Lisa when the draft ends: the draft report card. */
  draftRecap: DraftReport | null;
  /** Posted by Mona Lisa when a team picks up or drops a player. */
  move: ChatMove | null;
  /** Posted by Mona Lisa when a team's waiver turn starts, or when the week's waivers are done. */
  waiverTurn: ChatWaiverTurn | null;
  /** Posted by Mona Lisa when the commissioner starts next season. */
  nextSeason: { leagueId: string; season: number } | null;
}

/** How next season's draft order is set when the league runs it back. */
export type RenewOrder = 'reverse' | 'winner' | 'random' | 'later';

/** Draft order from last season's final standings: last place first, or the champion first. */
export type LastSeasonOrder = 'loserFirst' | 'winnerFirst';

export interface RenewOptions {
  /** This season's teams to bring back (the commissioner's always comes). Default: all. */
  teamIds?: number[];
  /** reverse: last place picks first. winner: the champion picks first. random: shuffled. later: set it before the draft. */
  order?: RenewOrder;
}

export interface ChatWaiverTurn {
  week: number;
  /** The team on the clock (null: this week's waivers are done). */
  teamId: number | null;
  /** When its turn runs out. */
  deadline: string | null;
  /** When the turn started (the clock's full length is deadline − startedAt). */
  startedAt: string;
  /** The team after it, if any. */
  nextTeamId: number | null;
  /** 1-based turn number, of `turns`. */
  turn: number;
  turns: number;
  /** Once done: when the next waivers open, if scheduled. */
  nextOpenAt: string | null;
  /** The league's waiver time zone, for showing times. */
  timeZone: string;
}

/** A pickup or drop, as its chat post shows it (players as they were at the time). */
export interface ChatMove {
  /** The transactions row, so the chat doesn't show the same move twice. */
  txId: number;
  teamId: number;
  /** add | drop | add_drop, with a waiver_ or commish_ prefix. */
  type: string;
  add: PlayerInfo | null;
  drop: PlayerInfo | null;
}

export interface ChatResponse {
  messages: ChatMessage[]; // oldest first
  reactions: readonly string[];
  /** KLIPY media search is set up (KLIPY_API_KEY). The meme maker works either way. */
  gifs: boolean;
}

export interface MediaItem extends ChatGif {
  kind: MediaKind;
  previewUrl: string;
}

export interface MediaSearchResult {
  items: MediaItem[];
  hasNext: boolean;
  page: number;
}

// ------------------------------------------------------------------ NFL playoff picture

export interface NflStandings {
  season: number;
  phase: NflPhase;
  /** The NFL week in progress or up next (Mona Lisa numbering, 19–22 = postseason). */
  week: number | null;
  weekLabel: string | null;
  conferences: { name: Conference; rows: NflStandingRow[] }[];
  /** NFL teams whose players count as "in the playoffs". */
  marks: Record<string, PlayoffMark>;
  /** Postseason games, once the matchups are set. */
  postGames: NflGame[];
  /** NFL team → how many players the signed-in manager rosters from it. */
  mine: Record<string, number>;
  updatedAt: string;
}

export interface NflScheduleItem {
  week: number;
  label: string;
  date: string | null;
  /** null for the bye week. */
  opponent: string | null;
  home: boolean;
  status: NflGame['status'] | 'bye';
  teamPts: number | null;
  oppPts: number | null;
  result: 'W' | 'L' | 'T' | null;
  oppRecord: string | null;
}

export interface NflDepthSlot {
  slot: string;
  players: { player: PlayerInfo; order: number; age: number | null }[];
}

export interface NflStatTable {
  key: 'passing' | 'rushing' | 'receiving' | 'kicking';
  title: string;
  columns: string[];
  rows: { player: PlayerInfo; values: string[] }[];
}

export interface NflInjury {
  player: PlayerInfo;
  status: string;
  bodyPart: string | null;
  notes: string | null;
  practice: string | null;
  since: string | null;
}

export interface NflTeamDetail {
  team: string;
  row: NflStandingRow;
  mark: PlayoffMark | null;
  phase: NflPhase;
  schedule: NflScheduleItem[];
  depth: NflDepthSlot[];
  stats: NflStatTable[];
  injuries: NflInjury[];
  /** Player id → fantasy team id, for players rostered in this league. */
  owners: Record<string, number>;
}

/** A headline from ESPN's public news feeds. */
export interface NewsItem {
  id: string;
  /** 'note': a short fantasy update with analysis (ESPN Fantasy, from RotoWire); 'video'; 'story'. */
  kind: 'note' | 'story' | 'video';
  /** "Fantasy note", "Video", "Preview", "Recap", "Story" … */
  label: string;
  headline: string;
  /** The analysis for a note, or the story's summary. */
  summary: string | null;
  published: string;
  url: string | null;
  image: string | null;
}

export interface NewsFeed {
  items: NewsItem[];
  /** Where to read more on ESPN. */
  moreUrl: string | null;
}

/** A team in a league, as listed on the account screens. */
export interface LeagueTeam {
  leagueId: string;
  leagueName: string;
  season: number;
  startWeek: number;
  team: TeamSummary;
}

export interface AccountInfo {
  id: string;
  username: string;
  /** The phone for PIN resets, formatted for its owner (null = none). */
  phone: string | null;
  phoneVerified: boolean;
  createdAt: string;
}

/** GET /api/account: who this browser is signed in as. */
export interface AccountView {
  /** null = not signed in to an account. */
  account: AccountInfo | null;
  /** Teams the account owns, newest league first. */
  teams: LeagueTeam[];
  /** Teams this browser signed in to by team PIN that could join the account (or a new one). */
  deviceTeams: LeagueTeam[];
  /** PIN resets by text are switched on. */
  sms: boolean;
}

/** One trade, as the trades page shows it. */
export interface TradeView {
  id: number;
  /** The team that offered the trade, and what it gives. */
  fromTeamId: number;
  give: string[];
  /** The team it was offered to, and what it gives back. */
  toTeamId: number;
  get: string[];
  note: string | null;
  status: TradeStatus;
  createdAt: string;
  /** When it was accepted (review starts), declined or cancelled. */
  respondedAt: string | null;
  /** Vote mode: when the league's veto window closes. */
  reviewEndsAt: string | null;
  closedAt: string | null;
  /** Why it failed or who vetoed it. */
  resultNote: string | null;
  /** Vote mode: vetoes so far, and how many it takes. */
  vetoes: number;
  vetoesNeeded: number | null;
  /** My vote, if I can vote on it. */
  myVote: 'veto' | 'keep' | null;
  /** What I can do with it right now. */
  can: { accept: boolean; decline: boolean; cancel: boolean; approve: boolean; veto: boolean; vote: boolean };
}

export interface TradesResponse {
  mode: TradeMode;
  reviewHours: number;
  trades: TradeView[];
  players: Record<string, PlayerInfo>;
}

/** One finished season in the trophy room (carried into each new season). */
export interface HistoryEntry {
  id: number;
  season: number;
  champion: string;
  championManager: string | null;
  points: number | null;
  runnerUp: string | null;
  topScorer: string | null;
  topScorerPoints: number | null;
  note: string | null;
}

export interface HistoryResponse {
  leagueName: string;
  season: number;
  /** This season so far (or final). */
  awards: SeasonAwards;
  players: Record<string, PlayerInfo>;
  /** Past seasons, newest first. */
  seasons: HistoryEntry[];
  /** The league's next season, once the commissioner has started it. */
  nextLeagueId: string | null;
  previousLeagueId: string | null;
  canEdit: boolean;
  /** The commissioner can start next season (this one is over and it hasn't been started). */
  canRenew: boolean;
}

/** One fantasy team's players lined up by their NFL team's next game. */
export interface PathsGroup {
  /** game: a scheduled game; bye: a #1 seed sitting out the Wild Card round; tbd: in the playoffs, opponent not set; out: no games left. */
  kind: 'game' | 'bye' | 'tbd' | 'out';
  gameId: string | null;
  /** The NFL team, for bye / tbd / out groups. */
  nflTeam: string | null;
  playerIds: string[];
}

export interface PathsTeam {
  teamId: number;
  rank: number;
  /** Points banked so far. */
  points: number;
  /** Expected points still to come, its likely range, and the best case. */
  mean: number;
  low: number;
  high: number;
  ceiling: number;
  /** Share of simulated seasons this team finishes first. */
  titleOdds: number;
  /** Players with games left. */
  alive: number;
  total: number;
  groups: PathsGroup[];
}

export interface PathsGame {
  id: string;
  week: number;
  label: string;
  date: string | null;
  status: 'complete' | 'in_game' | 'pre_game';
  home: string;
  away: string;
  /** Fantasy teams with players on each side. */
  homeTeams: { teamId: number; playerIds: string[] }[];
  awayTeams: { teamId: number; playerIds: string[] }[];
}

export interface PathsResponse {
  phase: 'regular' | 'post' | 'done';
  /** League weeks still to lock (the ones the projections cover). */
  weeks: number[];
  teams: PathsTeam[];
  /** The next slate of NFL games with fantasy players in them. */
  games: PathsGame[];
  players: Record<string, PlayerInfo & { perGame: number; games: number; maxGames: number }>;
  nfl: Record<string, { seed: number | null; conference: string; playoffChance: number; games: number; maxGames: number }>;
  updatedAt: string;
}

/** A manager's season in review: the shareable "Wrapped" card. */
export interface WrappedResponse {
  leagueName: string;
  season: number;
  teamId: number;
  /** Every week is over. */
  final: boolean;
  weeksPlayed: number;
  rank: number;
  teams: number;
  total: number;
  /** The league's average total, for comparison. */
  leagueAverage: number;
  bestWeek: { week: number; label: string; points: number } | null;
  worstWeek: { week: number; label: string; points: number } | null;
  /** The player who scored the most for this team as a starter. */
  mvp: { playerId: string; points: number } | null;
  firstPick: { playerId: string; pickNo: number; points: number } | null;
  /** The drafted player (after the first round) who scored the most. */
  gem: { playerId: string; pickNo: number; points: number } | null;
  /** Points left on the bench across the season (best lineup minus the real one). */
  benchPoints: number;
  /** Adds, drops, waiver claims and trades. */
  moves: number;
  /** The team closest in the standings. */
  rival: { teamId: number; gap: number } | null;
  persona: { emoji: string; title: string; line: string };
  players: Record<string, PlayerInfo>;
}
