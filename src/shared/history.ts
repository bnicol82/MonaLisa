/** The trophy room: a season's winners and records, from its week-by-week scores. */

export interface SeasonAwards {
  /** Every week has been played and its points are final. */
  final: boolean;
  /** First and second in season total (the champion and runner-up once it's final). */
  leader: { teamId: number; total: number } | null;
  runnerUp: { teamId: number; total: number } | null;
  /** The best single week by a team. */
  topWeek: { teamId: number; week: number; points: number } | null;
  /** The player who scored the most points in starting lineups over the season. */
  topPlayer: { playerId: string; points: number } | null;
  /** The best single game by a starter. */
  bestGame: { playerId: string; teamId: number; week: number; points: number } | null;
}

interface ScoresLike {
  standings: { teamId: number; total: number }[];
  weeks: { week: number; locked: boolean; live: boolean }[];
  teamWeeks: { teamId: number; week: number; total: number; starters: { playerId: string | null; points: number }[] }[];
}

const round = (n: number) => Math.round(n * 100) / 100;

export function seasonAwards(s: ScoresLike): SeasonAwards {
  const played = new Set(s.weeks.filter((w) => w.locked).map((w) => w.week));
  const final = s.weeks.length > 0 && s.weeks.every((w) => w.locked && !w.live);
  const ranked = [...s.standings].sort((a, b) => b.total - a.total);
  const any = ranked.some((r) => r.total !== 0);
  let topWeek: SeasonAwards['topWeek'] = null;
  let bestGame: SeasonAwards['bestGame'] = null;
  const byPlayer = new Map<string, number>();
  for (const tw of s.teamWeeks) {
    if (!played.has(tw.week)) continue;
    if (!topWeek || tw.total > topWeek.points) topWeek = { teamId: tw.teamId, week: tw.week, points: tw.total };
    for (const st of tw.starters) {
      if (!st.playerId) continue;
      byPlayer.set(st.playerId, (byPlayer.get(st.playerId) ?? 0) + st.points);
      if (!bestGame || st.points > bestGame.points) bestGame = { playerId: st.playerId, teamId: tw.teamId, week: tw.week, points: st.points };
    }
  }
  let topPlayer: SeasonAwards['topPlayer'] = null;
  for (const [playerId, points] of byPlayer) if (!topPlayer || points > topPlayer.points) topPlayer = { playerId, points: round(points) };
  return {
    final,
    leader: any && ranked[0] ? { teamId: ranked[0].teamId, total: ranked[0].total } : null,
    runnerUp: any && ranked[1] ? { teamId: ranked[1].teamId, total: ranked[1].total } : null,
    topWeek: topWeek && topWeek.points > 0 ? topWeek : null,
    topPlayer: topPlayer && topPlayer.points > 0 ? topPlayer : null,
    bestGame: bestGame && bestGame.points > 0 ? bestGame : null,
  };
}
