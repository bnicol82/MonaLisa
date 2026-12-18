/**
 * What's left for each NFL team in a Mona Lisa season: how many more games its players can
 * score in (regular-season games still to play in league weeks, plus the playoff games the
 * team can expect), and which fantasy players are still "alive".
 *
 * Playoff games are an estimate: a team's chance of making the playoffs comes from where it
 * stands (clinched, in position, in the hunt), and each playoff game is won with a chance
 * based on its record. A #1 seed skips the Wild Card round, so it has one fewer game to play.
 */
import { isFinal, pctOf, type NflGame, type NflStandingRow, type NflStandingsResult } from './standings.js';

const POST_WEEKS = [19, 20, 21, 22];

/** Chance a team makes the playoffs, from where it stands now. */
export function playoffChance(row: NflStandingRow, phase: NflStandingsResult['phase']): number {
  if (phase !== 'regular') return row.seed != null ? 1 : 0;
  if (row.clinch === '*' || row.clinch === 'z' || row.clinch === 'x') return 1;
  if (row.clinch === 'e' || row.status === 'out') return 0;
  if (row.seed != null) return 0.8;
  return row.rank === 8 ? 0.35 : row.rank === 9 ? 0.2 : row.rank === 10 ? 0.1 : 0.04;
}

/** Chance of winning a playoff game, from the regular-season record (kept between 30% and 70%). */
export function playoffWinChance(row: NflStandingRow): number {
  return Math.min(0.7, Math.max(0.3, 0.5 + (pctOf(row.record) - 0.5) * 0.5));
}

/** Where an NFL team stands for the rest of a Mona Lisa season. */
export interface TeamOutlook {
  team: string;
  conference: NflStandingRow['conference'];
  /** Current or projected playoff seed (null when out of position). */
  seed: number | null;
  /** League weeks with a regular-season game still to play. */
  regularWeeks: number[];
  /** Chance of reaching the playoffs from here (1 once in or still alive, 0 once out). */
  playoffChance: number;
  /** Chance of winning each playoff game. */
  winChance: number;
  /** Playoff weeks the team could still play, in order (a #1 seed skips the Wild Card round). */
  playoffWeeks: number[];
}

/** Every NFL team's remaining schedule and playoff odds, counting only weeks from `fromWeek` on. */
export function teamOutlooks(games: NflGame[], standings: NflStandingsResult, fromWeek: number): TeamOutlook[] {
  const rows = standings.conferences.flatMap((c) => c.rows);
  return rows.map((row) => {
    const team = row.team;
    const regularWeeks = [
      ...new Set(
        games.filter((g) => g.week <= 18 && g.week >= fromWeek && !isFinal(g) && (g.home === team || g.away === team)).map((g) => g.week),
      ),
    ].sort((a, b) => a - b);
    let chance = 0;
    let playoffWeeks: number[] = [];
    if (standings.phase === 'regular') {
      chance = playoffChance(row, 'regular');
      const seed = row.seed ?? 7;
      playoffWeeks = chance > 0 ? (seed === 1 ? POST_WEEKS.slice(1) : POST_WEEKS).filter((w) => w >= fromWeek) : [];
    } else if (standings.phase === 'post' && row.alive) {
      // Rounds this team still has to play: after its last finished game (a #1 seed starts in round 2).
      const played = games.filter((g) => g.week >= 19 && isFinal(g) && (g.home === team || g.away === team));
      const lastPlayed = played.reduce((m, g) => Math.max(m, g.week), 0);
      const firstRound = row.seed === 1 ? 20 : 19;
      playoffWeeks = POST_WEEKS.filter((w) => w > lastPlayed && w >= firstRound && w >= fromWeek);
      chance = playoffWeeks.length ? 1 : 0;
    }
    return { team, conference: row.conference, seed: row.seed, regularWeeks, playoffChance: chance, winChance: playoffWinChance(row), playoffWeeks };
  });
}

/** Expected games for one team: regular games left plus playoff games weighted by the odds of getting there. */
export function expectedGames(o: TeamOutlook): number {
  const post = o.playoffChance * o.playoffWeeks.reduce((sum, _w, i) => sum + o.winChance ** i, 0);
  return o.regularWeeks.length + post;
}

/** Expected games left for every NFL team, counting only weeks from `fromWeek` on. */
export function expectedGamesLeft(games: NflGame[], standings: NflStandingsResult, fromWeek: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of teamOutlooks(games, standings, fromWeek)) out[o.team] = Math.round(expectedGames(o) * 10) / 10;
  return out;
}

/** Is this NFL team still playing for Mona Lisa purposes? (Postseason: still alive. Before: in playoff position.) */
export function teamAlive(team: string | null | undefined, marks: Record<string, unknown>): boolean {
  return team != null && team in marks;
}
