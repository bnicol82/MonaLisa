/**
 * The draft report card: a grade for each team, plus the steals and reaches.
 *
 * Each player is worth his projected points per game times the games his NFL team is
 * expected to play in the league's weeks (so a star on a team likely to go one-and-done is
 * worth less than one headed for a deep run). A team's strength is its best four starters
 * plus a little for the bench; grades come from how far a team is above or below the league
 * average. A steal is a player taken well after his rank said he'd go; a reach is the reverse.
 */
import { optimalLineup, type RosterEntry } from './lineup.js';

export interface ReportPick {
  pickNo: number;
  teamId: number;
  playerId: string;
  positions: readonly string[];
  /** Overall rank (lower is better); null if unranked. */
  rank: number | null;
  /** Projected points for the rest of the league's season. */
  value: number;
}

export interface ReportValuePick {
  playerId: string;
  pickNo: number;
  /** How many picks later (steal, positive) or earlier (reach, negative) than his rank said. */
  diff: number;
}

export interface TeamReport {
  teamId: number;
  grade: string;
  /** Projected points for the rest of the season (best lineup each week, roughly). */
  projected: number;
  /** 1 = strongest draft. */
  place: number;
  steal: ReportValuePick | null;
  reach: ReportValuePick | null;
}

export interface DraftReportCore {
  teams: TeamReport[];
  steal: (ReportValuePick & { teamId: number }) | null;
  reach: (ReportValuePick & { teamId: number }) | null;
}

const BENCH_WEIGHT = 0.25;
/** A pick has to beat its rank by at least this many spots to count as a steal or a reach. */
const MIN_GAP = 3;

export function gradeFor(z: number): string {
  if (z >= 1.2) return 'A+';
  if (z >= 0.7) return 'A';
  if (z >= 0.35) return 'A-';
  if (z >= 0.1) return 'B+';
  if (z >= -0.15) return 'B';
  if (z >= -0.4) return 'B-';
  if (z >= -0.75) return 'C+';
  if (z >= -1.1) return 'C';
  return 'D';
}

export function draftReport(picks: readonly ReportPick[], teamIds: readonly number[]): DraftReportCore {
  // Where each player "should" have gone: his place among everyone drafted, by rank.
  const ranked = [...picks].filter((p) => p.rank != null).sort((a, b) => a.rank! - b.rank! || a.pickNo - b.pickNo);
  const expected = new Map(ranked.map((p, i) => [p.playerId, i + 1]));
  const diffOf = (p: ReportPick): ReportValuePick | null => {
    const e = expected.get(p.playerId);
    return e == null ? null : { playerId: p.playerId, pickNo: p.pickNo, diff: p.pickNo - e };
  };

  const strength = new Map<number, number>();
  for (const teamId of teamIds) {
    const mine = picks.filter((p) => p.teamId === teamId);
    const value = new Map(mine.map((p) => [p.playerId, p.value]));
    const entries: RosterEntry[] = mine.map((p) => ({ playerId: p.playerId, positions: p.positions, rank: p.rank }));
    const starters = new Set(optimalLineup(entries, (id) => value.get(id) ?? 0).filter((id): id is string => id != null));
    let total = 0;
    for (const p of mine) total += starters.has(p.playerId) ? p.value : p.value * BENCH_WEIGHT;
    strength.set(teamId, total);
  }
  const values = [...strength.values()];
  const mean = values.reduce((s, v) => s + v, 0) / Math.max(values.length, 1);
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(values.length, 1));
  const order = [...teamIds].sort((a, b) => (strength.get(b) ?? 0) - (strength.get(a) ?? 0));

  const teams: TeamReport[] = teamIds.map((teamId) => {
    const s = strength.get(teamId) ?? 0;
    const diffs = picks
      .filter((p) => p.teamId === teamId)
      .map(diffOf)
      .filter((d): d is ReportValuePick => d != null);
    const best = diffs.reduce<ReportValuePick | null>((m, d) => (!m || d.diff > m.diff ? d : m), null);
    const worst = diffs.reduce<ReportValuePick | null>((m, d) => (!m || d.diff < m.diff ? d : m), null);
    return {
      teamId,
      grade: sd > 0.01 ? gradeFor((s - mean) / sd) : 'B',
      projected: Math.round(s * 10) / 10,
      place: order.indexOf(teamId) + 1,
      steal: best && best.diff >= MIN_GAP ? best : null,
      reach: worst && worst.diff <= -MIN_GAP ? worst : null,
    };
  });

  const all = picks.map((p) => ({ ...diffOf(p), teamId: p.teamId })).filter((d): d is ReportValuePick & { teamId: number } => d.playerId != null);
  const steal = all.reduce<(typeof all)[number] | null>((m, d) => (!m || d.diff > m.diff ? d : m), null);
  const reach = all.reduce<(typeof all)[number] | null>((m, d) => (!m || d.diff < m.diff ? d : m), null);
  return {
    teams,
    steal: steal && steal.diff >= MIN_GAP ? steal : null,
    reach: reach && reach.diff <= -MIN_GAP ? reach : null,
  };
}
