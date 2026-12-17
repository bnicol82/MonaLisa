import { STARTER_COUNT, STARTER_SLOTS, isEligibleForSlot } from './rules.js';

/** A lineup is the ordered starter slots; anything else on the roster is on the bench. */
export type LineupSlots = (string | null)[];

export interface RosterEntry {
  playerId: string;
  positions: readonly string[];
  /** Lower is better; used to pick a sensible automatic lineup. */
  rank?: number | null;
}

export function emptyLineup(): LineupSlots {
  return Array.from({ length: STARTER_COUNT }, () => null);
}

/** Returns a list of problems; empty means the lineup is legal. */
export function validateLineup(slots: LineupSlots, roster: readonly RosterEntry[]): string[] {
  const errors: string[] = [];
  if (slots.length !== STARTER_COUNT) {
    errors.push(`A lineup has exactly ${STARTER_COUNT} starter slots.`);
    return errors;
  }
  const byId = new Map(roster.map((r) => [r.playerId, r]));
  const seen = new Set<string>();
  slots.forEach((playerId, i) => {
    if (playerId == null) return;
    const entry = byId.get(playerId);
    if (!entry) {
      errors.push(`Slot ${i + 1}: that player is not on this roster.`);
      return;
    }
    if (seen.has(playerId)) errors.push(`Slot ${i + 1}: a player can only start once.`);
    seen.add(playerId);
    if (!isEligibleForSlot(i, entry.positions)) {
      errors.push(`Slot ${i + 1} (${STARTER_SLOTS[i].label}) can't hold a ${entry.positions.join('/')}.`);
    }
  });
  return errors;
}

/** Drop starters who are no longer on the roster or no longer eligible. */
export function sanitizeLineup(slots: LineupSlots | null | undefined, roster: readonly RosterEntry[]): LineupSlots {
  const out = emptyLineup();
  if (!slots) return out;
  const byId = new Map(roster.map((r) => [r.playerId, r]));
  const used = new Set<string>();
  for (let i = 0; i < STARTER_COUNT; i++) {
    const id = slots[i];
    const entry = id ? byId.get(id) : undefined;
    if (entry && !used.has(entry.playerId) && isEligibleForSlot(i, entry.positions)) {
      out[i] = entry.playerId;
      used.add(entry.playerId);
    }
  }
  return out;
}

/** Players whose games have started can't move (game-time locks). */
export type IsLocked = (playerId: string) => boolean;
const nothingLocked: IsLocked = () => false;

/**
 * Fill empty starter slots from the bench, best rank first. Keeps any starters
 * already set. The QB/RB/WR/TE slot prefers a quarterback. Locked bench players stay put.
 */
export function fillLineup(slots: LineupSlots, roster: readonly RosterEntry[], isLocked: IsLocked = nothingLocked): LineupSlots {
  const out = sanitizeLineup(slots, roster);
  const used = new Set(out.filter((x): x is string => x != null));
  const bench = [...roster]
    .filter((r) => !used.has(r.playerId) && !isLocked(r.playerId))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));

  const take = (i: number, prefer?: (r: RosterEntry) => boolean) => {
    const pool = bench.filter((r) => !used.has(r.playerId) && isEligibleForSlot(i, r.positions));
    const pick = (prefer && pool.find(prefer)) ?? pool[0];
    if (pick) {
      out[i] = pick.playerId;
      used.add(pick.playerId);
    }
  };

  if (out[0] == null) take(0, (r) => r.positions.includes('QB'));
  for (let i = 1; i < STARTER_COUNT; i++) if (out[i] == null) take(i);
  return out;
}

/**
 * The legal lineup with the highest total `value` (e.g. projected points). Among equal
 * totals it keeps the most current starters in place. Slots stay empty only when no
 * eligible player is left. Locked starters keep their slots and locked bench players stay benched.
 */
export function optimalLineup(
  roster: readonly RosterEntry[],
  value: (playerId: string) => number,
  current: LineupSlots = emptyLineup(),
  isLocked: IsLocked = nothingLocked,
): LineupSlots {
  let best = emptyLineup();
  let bestScore = -Infinity;
  let bestKept = -1;
  const slots = emptyLineup();
  const fixed = current.map((id) => (id != null && isLocked(id) ? id : null));
  const used = new Set<string>(roster.filter((r) => isLocked(r.playerId)).map((r) => r.playerId));
  fixed.forEach((id) => id && used.add(id));

  const visit = (i: number, score: number) => {
    if (i < STARTER_COUNT && fixed[i] != null) {
      slots[i] = fixed[i];
      visit(i + 1, score + value(fixed[i]!));
      slots[i] = null;
      return;
    }
    if (i === STARTER_COUNT) {
      const kept = slots.filter((id, k) => id != null && current[k] === id).length;
      if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && kept > bestKept)) {
        best = [...slots];
        bestScore = score;
        bestKept = kept;
      }
      return;
    }
    let placed = false;
    for (const r of roster) {
      if (used.has(r.playerId) || !isEligibleForSlot(i, r.positions)) continue;
      placed = true;
      used.add(r.playerId);
      slots[i] = r.playerId;
      visit(i + 1, score + value(r.playerId));
      used.delete(r.playerId);
      slots[i] = null;
    }
    if (!placed) visit(i + 1, score);
  };

  visit(0, 0);
  return best;
}
