/**
 * Lineup locks. With game-time locks (the default), each player locks when his NFL game kicks
 * off, so a Sunday player can still be swapped for a Monday night player. Players whose team
 * doesn't play that week (a bye, or knocked out of the playoffs) can move until the last kickoff.
 * Without the NFL schedule, or with "all at once" locks, everyone locks at the week's lock time.
 */
import type { GameStatus, LockMode, WeekInfo } from './types.js';

export const DEFAULT_LOCK_MODE: LockMode = 'game';

export function readLockMode(raw: string | null | undefined): LockMode {
  return raw === 'week' ? 'week' : 'game';
}

/** When a week starts and closes, from its games (game-time locks) or its lock time. */
export function weekWindow(
  mode: LockMode,
  weekLockAt: string | null,
  games: readonly GameStatus[] | null,
  now: number,
): Pick<WeekInfo, 'lockAt' | 'locked' | 'closeAt' | 'closed' | 'nextLockAt'> {
  const kicks = mode === 'game' && games?.length ? games.map((g) => Date.parse(g.kickoff)).filter(Number.isFinite) : [];
  if (kicks.length === 0) {
    const locked = weekLockAt != null && Date.parse(weekLockAt) <= now;
    return { lockAt: weekLockAt, locked, closeAt: weekLockAt, closed: locked, nextLockAt: null };
  }
  const first = Math.min(...kicks);
  const last = Math.max(...kicks);
  const upcoming = kicks.filter((k) => k > now);
  const started = first <= now;
  return {
    lockAt: new Date(first).toISOString(),
    locked: started,
    closeAt: new Date(last).toISOString(),
    closed: last <= now,
    nextLockAt: started && upcoming.length ? new Date(Math.min(...upcoming)).toISOString() : null,
  };
}

/** Is this player locked for the week right now? */
export function lockChecker(
  mode: LockMode,
  week: Pick<WeekInfo, 'lockAt' | 'closeAt'>,
  games: readonly GameStatus[] | null,
  teamOf: (playerId: string) => string | null | undefined,
  now: number,
): (playerId: string) => boolean {
  if (mode === 'game' && games?.length) {
    const kickoff = new Map<string, number>();
    for (const g of games) {
      kickoff.set(g.home, Date.parse(g.kickoff));
      kickoff.set(g.away, Date.parse(g.kickoff));
    }
    const close = week.closeAt ? Date.parse(week.closeAt) : Infinity;
    return (id) => {
      const team = teamOf(id);
      return ((team ? kickoff.get(team) : undefined) ?? close) <= now;
    };
  }
  const at = week.lockAt ? Date.parse(week.lockAt) : Infinity;
  return () => at <= now;
}

/** Why a lineup change isn't allowed (it moves a player whose game has started), or null. */
export function lockedMoveProblem(
  before: readonly (string | null)[],
  after: readonly (string | null)[],
  isLocked: (playerId: string) => boolean,
  nameOf: (playerId: string) => string,
): string | null {
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const was = before[i] ?? null;
    const now = after[i] ?? null;
    if (was === now) continue;
    if (was && isLocked(was)) return `${nameOf(was)}’s game has started, so that spot is locked.`;
    if (now && isLocked(now)) return `${nameOf(now)}’s game has started, so he can’t move into the lineup.`;
  }
  return null;
}

/** ESPN's season type and week for a Mona Lisa week (the Pro Bowl is ESPN's postseason week 4). */
export function espnWeek(week: number): { seasonType: 2 | 3; week: number } {
  if (week <= 18) return { seasonType: 2, week };
  return { seasonType: 3, week: week === 22 ? 5 : week - 18 };
}

/** Share of a game left to play, from ESPN's period and clock. */
export function gameRemaining(state: GameStatus['state'], period: number, clock: string, detail: string): number {
  if (state === 'pre') return 1;
  if (state === 'post') return 0;
  if (/half/i.test(detail)) return 0.5;
  const [m, s] = clock.split(':').map(Number);
  const left = (m ?? 0) + (s ?? 0) / 60;
  if (period >= 5) return 0.02; // overtime
  return Math.max(0, Math.min(1, ((4 - Math.max(1, period)) * 15 + left) / 60));
}
