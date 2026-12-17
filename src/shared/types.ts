/** Shapes shared by the API and the web client. */
import type { ScoringSettings } from './scoring.js';

import type { WaiverSettings } from './waivers.js';
import type { Conference } from './nfl.js';
import type { NflGame, NflPhase, NflStandingRow, PlayoffMark } from './standings.js';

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
  claimed: boolean;
  draftSlot: number | null;
  sleeperUserId: string | null;
}

export interface WeekInfo {
  week: number;
  label: string;
  short: string;
  lockAt: string | null;
  locked: boolean;
}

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
  currentWeek: number | null; // first unlocked week, or null after the Super Bowl locks
  myTeamId: number | null;
  isCommissioner: boolean;
  waivers: WaiverSummary;
}

/** Enough about waivers for badges and callouts on every page. */
export interface WaiverSummary {
  mode: 'waivers' | 'open' | 'off';
  open: boolean;
  week: number | null;
  onClockTeamId: number | null;
  nextOpenAt: string | null;
}

export interface WaiverTurnResult {
  teamId: number;
  outcome: 'pick' | 'pass' | 'skip' | 'timeout';
  at: string;
  playerId?: string | null;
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

export interface StarterScore {
  slot: number;
  playerId: string | null;
  points: number;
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

export interface ScoresResponse {
  standings: StandingsRow[];
  /** Each team's projected points for the next week to lock (Sleeper projections, league scoring). */
  projected: { week: number; totals: Record<number, number> } | null;
  weeks: { week: number; label: string; locked: boolean; live: boolean }[];
  teamWeeks: TeamWeekScore[];
  players: Record<string, PlayerInfo>;
  warnings: string[];
  updatedAt: string;
}

export interface RosterPlayer extends PlayerInfo {
  acquiredVia: string;
}

export interface TeamWeekView {
  week: number;
  label: string;
  locked: boolean;
  slots: (string | null)[];
  explicit: boolean; // false = carried over from an earlier week
  points: Record<string, number>; // every roster/lineup player's points that week
  total: number;
  /** Projected points for roster/lineup players, for the next week to lock; null otherwise. */
  projected: Record<string, number> | null;
  projectedTotal: number | null;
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
}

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

export interface ChatMessage {
  id: number;
  teamId: number | null; // null once the author's team has been removed
  body: string;
  createdAt: string;
  reactions: Record<string, number[]>; // emoji → team ids
}

export interface ChatResponse {
  messages: ChatMessage[]; // oldest first
  reactions: readonly string[];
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
