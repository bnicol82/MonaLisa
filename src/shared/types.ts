/** Shapes shared by the API and the web client. */
import type { ScoringSettings } from './scoring.js';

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
  avatar: string | null;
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
  picks: { pickNo: number; round: number; teamId: number; playerId: string; madeAt: string }[];
  onClock: { pickNo: number; round: number; teamId: number } | null;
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
