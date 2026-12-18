import { expectedGamesLeft, playoffChance, teamAlive } from '../src/shared/outlook';
import { draftReport } from '../src/shared/report';
import { vetoesNeeded } from '../src/shared/trades';
import type { NflGame, NflStandingRow, NflStandingsResult } from '../src/shared/standings';

const rec = { w: 0, l: 0, t: 0 };
function row(team: string, seed: number | null, w: number, l: number, extra: Partial<NflStandingRow> = {}): NflStandingRow {
  return {
    team, conference: 'AFC', division: 'AFC West', rank: seed ?? 12, divRank: 1, seed, status: seed ? 'in' : 'hunt', clinch: null,
    record: { w, l, t: 0 }, pct: w / (w + l), div: rec, conf: rec, home: rec, away: rec, pf: 0, pa: 0, streak: null, last5: '', remaining: 0, alive: null,
    ...extra,
  } as NflStandingRow;
}
const game = (week: number, away: string, home: string, status: NflGame['status'] = 'pre_game'): NflGame => ({
  id: `${week}${away}${home}`, week, date: null, away, home, status, homePts: null, awayPts: null,
});

describe('expected games left', () => {
  it('adds remaining league-week games and likely playoff games', () => {
    const standings: NflStandingsResult = {
      phase: 'regular',
      conferences: [{ name: 'AFC', rows: [row('KC', 1, 13, 1, { clinch: 'z' }), row('BUF', 5, 10, 4), row('NYJ', null, 3, 11, { clinch: 'e' })] }],
      marks: {},
    };
    const games = [game(15, 'KC', 'BUF', 'complete'), game(16, 'KC', 'NYJ'), game(17, 'BUF', 'NYJ'), game(18, 'KC', 'BUF')];
    const out = expectedGamesLeft(games, standings, 16);
    // NYJ: two regular games, no playoffs.
    expect(out.NYJ).toBe(2);
    // KC: two regular games, a bye in the Wild Card round, then three possible playoff games.
    expect(out.KC!).toBeGreaterThan(3);
    expect(out.KC!).toBeLessThan(5);
    // BUF: two games + an 80% playoff chance of up to four more.
    expect(out.BUF!).toBeGreaterThan(2.5);
    expect(playoffChance(standings.conferences[0]!.rows[2]!, 'regular')).toBe(0);
  });

  it('knows who is still alive', () => {
    expect(teamAlive('KC', { KC: {} })).toBe(true);
    expect(teamAlive('NYJ', { KC: {} })).toBe(false);
    expect(teamAlive(null, { KC: {} })).toBe(false);
  });
});

describe('draft report card', () => {
  it('grades the strongest draft highest and finds steals and reaches', () => {
    const picks = [
      { pickNo: 1, teamId: 1, playerId: 'a', positions: ['QB'], rank: 10, value: 50 },
      { pickNo: 2, teamId: 2, playerId: 'b', positions: ['QB'], rank: 1, value: 100 },
      { pickNo: 3, teamId: 2, playerId: 'c', positions: ['RB'], rank: 2, value: 90 },
      { pickNo: 4, teamId: 1, playerId: 'd', positions: ['RB'], rank: 3, value: 40 },
      { pickNo: 5, teamId: 1, playerId: 'e', positions: ['WR'], rank: 4, value: 30 },
      { pickNo: 6, teamId: 2, playerId: 'f', positions: ['WR'], rank: 5, value: 80 },
    ];
    const r = draftReport(picks, [1, 2]);
    const t1 = r.teams.find((t) => t.teamId === 1)!;
    const t2 = r.teams.find((t) => t.teamId === 2)!;
    expect(t2.place).toBe(1);
    expect(t2.projected).toBeGreaterThan(t1.projected);
    expect(t2.grade < t1.grade || t2.grade.startsWith('A')).toBe(true);
    // 'a' (rank 10) went first: a reach.
    expect(r.reach?.playerId).toBe('a');
  });
});

describe('trade votes', () => {
  it('needs a majority of the other managers to veto', () => {
    expect(vetoesNeeded(1)).toBe(1);
    expect(vetoesNeeded(4)).toBe(3);
    expect(vetoesNeeded(5)).toBe(3);
    expect(vetoesNeeded(0)).toBe(Infinity);
  });
});
