/**
 * Mona Lisa league rules: league size, roster shape and slot eligibility.
 *
 * Every team has four starters and a bench. In a full 8-manager league each
 * team carries 6 players (4 starters + 2 bench). Smaller leagues get a bigger
 * bench — see `defaultBenchSlots` — and a commissioner can override it.
 */

export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'] as const;
export type Position = (typeof POSITIONS)[number];

export const MIN_TEAMS = 2;
export const MAX_TEAMS = 8;
export const DEFAULT_TEAMS = MAX_TEAMS;

/** Bench size for a full (8-manager) league. */
export const BASE_BENCH_SLOTS = 2;
export const MAX_BENCH_SLOTS = 12;

export type SlotId = 'SUPER_FLEX' | 'FLEX';

export interface StarterSlot {
  id: SlotId;
  label: string;
  eligible: readonly Position[];
}

const SUPER_FLEX: StarterSlot = {
  id: 'SUPER_FLEX',
  label: 'QB/RB/WR/TE',
  eligible: ['QB', 'RB', 'WR', 'TE'],
};

const FLEX: StarterSlot = {
  id: 'FLEX',
  label: 'RB/WR/TE/K/DEF',
  eligible: ['RB', 'WR', 'TE', 'K', 'DEF'],
};

/** Starting lineup, in order: one QB/RB/WR/TE slot, then three RB/WR/TE/K/DEF slots. */
export const STARTER_SLOTS: readonly StarterSlot[] = [SUPER_FLEX, FLEX, FLEX, FLEX];
export const STARTER_COUNT = STARTER_SLOTS.length;

export function clampTeams(teamCount: number): number {
  return Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, Math.round(teamCount)));
}

/**
 * Default bench size for a league of `teamCount` managers.
 * 8 managers → 2 bench (6 players per team); each manager fewer than 8 adds one
 * bench spot, so the drafted player pool stays meaningful in small leagues.
 */
export function defaultBenchSlots(teamCount: number): number {
  return BASE_BENCH_SLOTS + (MAX_TEAMS - clampTeams(teamCount));
}

export function rosterSize(benchSlots: number): number {
  return STARTER_COUNT + benchSlots;
}

export function isPosition(value: unknown): value is Position {
  return typeof value === 'string' && (POSITIONS as readonly string[]).includes(value);
}

/** True when a player with any of `positions` may start in `slotIndex`. */
export function isEligibleForSlot(slotIndex: number, positions: readonly string[]): boolean {
  const slot = STARTER_SLOTS[slotIndex];
  if (!slot) return false;
  return positions.some((p) => (slot.eligible as readonly string[]).includes(p));
}

/** Emoji reactions allowed in league chat. */
export const CHAT_REACTIONS = ['🔥', '😂', '💀', '👑', '🎨', '😭'] as const;
export const CHAT_MAX_LENGTH = 500;
