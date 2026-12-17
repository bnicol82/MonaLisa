/** Snake draft ordering, the pick clock and autopick. */
import { STARTER_COUNT } from './rules.js';
import { optimalLineup, type RosterEntry } from './lineup.js';

export interface DraftSlot {
  pickNo: number; // 1-based overall pick
  round: number; // 1-based
  pickInRound: number; // 1-based
  teamId: number;
}

/** Full snake order: round 1 in draft order, round 2 reversed, and so on. */
export function snakeOrder(teamIdsInDraftOrder: readonly number[], rounds: number): DraftSlot[] {
  const n = teamIdsInDraftOrder.length;
  const out: DraftSlot[] = [];
  for (let r = 1; r <= rounds; r++) {
    const order = r % 2 === 1 ? teamIdsInDraftOrder : [...teamIdsInDraftOrder].reverse();
    order.forEach((teamId, i) => {
      out.push({ pickNo: (r - 1) * n + i + 1, round: r, pickInRound: i + 1, teamId });
    });
  }
  return out;
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ------------------------------------------------------------------ pick clock

/** Pick clock choices offered to the commissioner, in seconds (null = no clock). */
export const PICK_CLOCK_OPTIONS: readonly (number | null)[] = [null, 30, 60, 90, 120, 180, 300, 600, 3600, 4 * 3600, 8 * 3600, 24 * 3600];
export const MIN_PICK_SECONDS = 10;
export const MAX_PICK_SECONDS = 24 * 3600;

/** "90 sec", "2 min", "8 hours", or "No clock". */
export function pickClockLabel(seconds: number | null): string {
  if (seconds == null) return 'No clock';
  if (seconds < 60 || seconds % 60 !== 0) return `${seconds} sec`;
  const minutes = seconds / 60;
  if (minutes < 60 || minutes % 60 !== 0) return `${minutes} min`;
  const hours = minutes / 60;
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

// -------------------------------------------------------------------- autopick

/** Positions a team rarely wants more of; autopick avoids going past these counts. */
const POSITION_CAPS: Record<string, number> = { QB: 2, TE: 2, K: 1, DEF: 1 };

function startersFilled(roster: readonly RosterEntry[]): number {
  return optimalLineup(roster, () => 1).filter((id) => id != null).length;
}

/**
 * The player to draft when a manager's clock runs out. `candidates` are the available
 * players, best first. While the team can't field four starters, it takes the best player
 * who fills an open starting spot; after that, the best player who doesn't stack a
 * position (a third QB, a second kicker…). Returns null when no one is available.
 */
export function chooseAutopick<T extends RosterEntry>(roster: readonly RosterEntry[], candidates: readonly T[]): T | null {
  if (candidates.length === 0) return null;
  const filled = startersFilled(roster);
  if (filled < STARTER_COUNT) {
    const helps = new Map<string, boolean>(); // by position set: only a handful of distinct ones
    for (const c of candidates) {
      const key = [...c.positions].sort().join('/');
      if (!helps.has(key)) helps.set(key, startersFilled([...roster, c]) > filled);
      if (helps.get(key)) return c;
    }
  }
  const counts = new Map<string, number>();
  for (const r of roster) for (const p of r.positions) counts.set(p, (counts.get(p) ?? 0) + 1);
  const underCap = (c: RosterEntry) => c.positions.every((p) => (counts.get(p) ?? 0) < (POSITION_CAPS[p] ?? Infinity));
  return candidates.find(underCap) ?? candidates[0]!;
}
