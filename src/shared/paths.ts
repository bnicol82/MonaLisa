/**
 * Playoff paths: how each fantasy team's season can still play out.
 *
 * The rest of the season is played out many times with the same model the mock draft uses
 * (regular-season games on the schedule; playoff odds and win chances from the NFL standings).
 * In each run, every roster scores its best lineup each week, so the projections account for
 * byes and players whose teams get knocked out. From those runs come each team's expected
 * points, a likely range, and how often it finishes first: its title odds. The best case is
 * every one of a team's NFL teams winning out.
 */
import { rosterTotals, sampleScenarios, seededRandom } from './mock.js';
import type { TeamOutlook } from './outlook.js';
import type { PlayerInfo } from './types.js';

export interface PathPlayer extends PlayerInfo {
  /** Projected points per game in league scoring. */
  perGame: number;
  /** Expected games left (in weeks still to lock). */
  games: number;
  /** Games left if his team wins out. */
  maxGames: number;
}

export interface PathTeamInput {
  teamId: number;
  /** Points banked so far. */
  points: number;
  playerIds: string[];
}

export interface PathOdds {
  teamId: number;
  /** Expected points still to come. */
  mean: number;
  /** 10th and 90th percentile of points still to come. */
  low: number;
  high: number;
  /** Points still to come if every one of the team's NFL teams wins out. */
  ceiling: number;
  /** Share of simulated seasons the team finishes first (ties split). */
  titleOdds: number;
}

/** Games left for a team that wins out. */
export function maxGames(o: TeamOutlook): number {
  return o.regularWeeks.length + (o.playoffChance > 0 ? o.playoffWeeks.length : 0);
}

export function pathOdds(
  teams: readonly PathTeamInput[],
  players: ReadonlyMap<string, PathPlayer>,
  outlooks: readonly TeamOutlook[],
  weeks: readonly number[],
  count = 500,
  seed = 20260101,
): PathOdds[] {
  const rosters = teams.map((t) => t.playerIds.map((id) => players.get(id)).filter((p): p is PathPlayer => p != null));
  if (weeks.length === 0) {
    const best = Math.max(...teams.map((t) => t.points), 0);
    const leaders = teams.filter((t) => t.points === best).length;
    return teams.map((t) => ({ teamId: t.teamId, mean: 0, low: 0, high: 0, ceiling: 0, titleOdds: t.points === best ? 1 / leaders : 0 }));
  }
  const masks = sampleScenarios(outlooks, weeks, count, seededRandom(seed));
  const totals = rosters.map((r) => rosterTotals(r, masks, weeks.length, count));

  // Best case: every team with a shot plays every week left.
  const index = new Map(weeks.map((w, i) => [w, i]));
  const full = new Map<string, Int32Array>();
  for (const o of outlooks) {
    let mask = 0;
    for (const w of [...o.regularWeeks, ...(o.playoffChance > 0 ? o.playoffWeeks : [])]) {
      const i = index.get(w);
      if (i != null) mask |= 1 << i;
    }
    full.set(o.team, Int32Array.of(mask));
  }

  const wins = new Array<number>(teams.length).fill(0);
  for (let s = 0; s < count; s++) {
    let best = -Infinity;
    let leaders: number[] = [];
    teams.forEach((t, i) => {
      const final = t.points + totals[i]![s]!;
      if (final > best + 1e-9) {
        best = final;
        leaders = [i];
      } else if (Math.abs(final - best) <= 1e-9) leaders.push(i);
    });
    for (const i of leaders) wins[i]! += 1 / leaders.length;
  }

  return teams.map((t, i) => {
    const sorted = [...totals[i]!].sort((a, b) => a - b);
    const mean = sorted.reduce((a, b) => a + b, 0) / count;
    return {
      teamId: t.teamId,
      mean: round1(mean),
      low: round1(sorted[Math.floor(count * 0.1)]!),
      high: round1(sorted[Math.floor(count * 0.9)]!),
      ceiling: round1(rosterTotals(rosters[i]!, full, weeks.length, 1)[0]!),
      titleOdds: Math.round((wins[i]! / count) * 1000) / 1000,
    };
  });
}

const round1 = (n: number) => Math.round(n * 10) / 10;
