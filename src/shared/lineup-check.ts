/**
 * Lineup problems for one week: an empty starter slot, a starter who is out or hurt, or a
 * starter whose NFL team doesn't play that week (a bye, or knocked out of the playoffs).
 * Used by the Team page and by the lineup reminders the server sends to phones.
 */
import { STARTER_COUNT, isEligibleForSlot } from './rules.js';
import type { GameStatus, PlayerInfo } from './types.js';

export type LineupProblemKind = 'empty' | 'out' | 'doubtful' | 'questionable' | 'no-game' | 'no-team';

export interface LineupProblem {
  kind: LineupProblemKind;
  slot: number;
  playerId: string | null;
  /** Short and readable on a phone lock screen: "Josh Allen is Out". */
  message: string;
  /** 'high' = he scores nothing; 'low' = worth a look. */
  severity: 'high' | 'low';
  /** The best bench player who could take the slot, if any. */
  swapId: string | null;
}

/** Sleeper injury statuses that mean a player won't play. */
export const OUT_STATUSES = new Set(['IR', 'Out', 'PUP', 'Sus', 'NA', 'DNR']);

export interface LineupCheckInput {
  /** Starter slots, in order (null = empty). */
  slots: readonly (string | null)[];
  /** Everyone on the roster, starters included. */
  roster: readonly string[];
  players: Readonly<Record<string, PlayerInfo>> | ReadonlyMap<string, PlayerInfo>;
  /** The week's games by NFL team code, or null when the schedule isn't known. */
  games: Readonly<Record<string, GameStatus>> | null;
  /** Players whose games have started: nothing can be done about them now. */
  lockedIds?: Iterable<string>;
  /** Projected points, to pick the best bench swap. */
  projected?: Readonly<Record<string, number>> | null;
}

function lookup(players: LineupCheckInput['players'], id: string): PlayerInfo | undefined {
  return players instanceof Map ? players.get(id) : (players as Record<string, PlayerInfo>)[id];
}

/** Why `p` can't score this week, or null if he's good to go (Questionable counts as good). */
function blocker(p: PlayerInfo | undefined, games: LineupCheckInput['games']): LineupProblemKind | null {
  if (!p) return null;
  if (!p.team) return 'no-team';
  if (p.injury && OUT_STATUSES.has(p.injury)) return 'out';
  if (games && !games[p.team]) return 'no-game';
  if (p.injury === 'Doubtful') return 'doubtful';
  return null;
}

export function lineupProblems(input: LineupCheckInput): LineupProblem[] {
  const { slots, roster, players, games } = input;
  const locked = new Set(input.lockedIds ?? []);
  const starters = new Set(slots.filter((s): s is string => s != null));
  const proj = input.projected ?? {};
  const used = new Set<string>();

  const bestSwap = (slot: number): string | null => {
    const options = roster
      .filter((id) => !starters.has(id) && !locked.has(id) && !used.has(id))
      .map((id) => ({ id, p: lookup(players, id) }))
      .filter((x): x is { id: string; p: PlayerInfo } => x.p != null)
      .filter((x) => isEligibleForSlot(slot, x.p.positions) && blocker(x.p, games) == null && x.p.injury !== 'Questionable')
      .sort((a, b) => (proj[b.id] ?? 0) - (proj[a.id] ?? 0) || (a.p.rank ?? 1e9) - (b.p.rank ?? 1e9));
    const pick = options[0]?.id ?? null;
    if (pick) used.add(pick);
    return pick;
  };

  const out: LineupProblem[] = [];
  for (let slot = 0; slot < STARTER_COUNT; slot++) {
    const id = slots[slot] ?? null;
    if (id == null) {
      out.push({ kind: 'empty', slot, playerId: null, message: `Starter ${slot + 1} is empty`, severity: 'high', swapId: bestSwap(slot) });
      continue;
    }
    if (locked.has(id)) continue;
    const p = lookup(players, id);
    const name = p?.name ?? 'A starter';
    const kind = blocker(p, games) ?? (p?.injury === 'Questionable' ? 'questionable' : null);
    if (!kind) continue;
    const message =
      kind === 'no-team'
        ? `${name} isn’t on an NFL team`
        : kind === 'no-game'
          ? `${name}’s team doesn’t play this week`
          : kind === 'out'
            ? `${name} is ${p!.injury === 'IR' ? 'on IR' : p!.injury === 'Sus' ? 'suspended' : 'Out'}`
            : `${name} is ${kind === 'doubtful' ? 'Doubtful' : 'Questionable'}`;
    const severity = kind === 'questionable' || kind === 'doubtful' ? 'low' : 'high';
    out.push({ kind, slot, playerId: id, message, severity, swapId: kind === 'questionable' ? null : bestSwap(slot) });
  }
  return out;
}

/** "Josh Allen is Out · Starter 3 is empty" — at most `max` problems, high ones first. */
export function lineupProblemsText(problems: LineupProblem[], max = 2): string {
  const sorted = [...problems].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
  const shown = sorted.slice(0, max).map((p) => p.message);
  const more = sorted.length - shown.length;
  return shown.join(' · ') + (more > 0 ? ` · +${more} more` : '');
}
