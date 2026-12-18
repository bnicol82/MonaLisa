import { maxGames, pathOdds, type PathPlayer } from '../src/shared/paths';
import type { TeamOutlook } from '../src/shared/outlook';

const o = (team: string, seed: number | null, chance: number, win = 0.6): TeamOutlook => ({
  team, conference: 'AFC', seed, regularWeeks: [17, 18], playoffChance: chance, winChance: win,
  playoffWeeks: chance > 0 ? (seed === 1 ? [20, 21, 22] : [19, 20, 21, 22]) : [],
});
const pl = (id: string, team: string, perGame: number, position = 'WR'): PathPlayer => ({
  id, name: id, position, positions: [position], team, status: null, injury: null, rank: 1, perGame, games: 0, maxGames: 0,
});

describe('playoff paths', () => {
  const outlooks = [o('KC', 1, 1), o('BUF', 2, 1), o('NYJ', null, 0)];
  const weeks = [17, 18, 19, 20, 21, 22];
  const players = new Map(
    [pl('k1', 'KC', 20, 'QB'), pl('k2', 'KC', 15), pl('k3', 'KC', 12), pl('k4', 'KC', 10), pl('j1', 'NYJ', 20, 'QB'), pl('j2', 'NYJ', 15), pl('j3', 'NYJ', 12), pl('j4', 'NYJ', 10)].map((p) => [p.id, p]),
  );

  it('counts games left if a team wins out', () => {
    expect(maxGames(outlooks[0]!)).toBe(5); // two regular + three (bye in the Wild Card round)
    expect(maxGames(outlooks[1]!)).toBe(6);
    expect(maxGames(outlooks[2]!)).toBe(2);
  });

  it('favors the team whose players keep playing, even from behind', () => {
    const r = pathOdds(
      [
        { teamId: 1, points: 100, playerIds: ['k1', 'k2', 'k3', 'k4'] },
        { teamId: 2, points: 150, playerIds: ['j1', 'j2', 'j3', 'j4'] },
      ],
      players,
      outlooks,
      weeks,
    );
    const kc = r.find((t) => t.teamId === 1)!;
    const nyj = r.find((t) => t.teamId === 2)!;
    // NYJ's players have exactly two games left: 57 points each.
    expect(nyj.mean).toBeCloseTo(114, 0);
    expect(nyj.ceiling).toBeCloseTo(114, 0);
    // KC plays two, then at least one playoff game: 57 x 3 at worst, 57 x 5 at best.
    expect(kc.low).toBeGreaterThanOrEqual(171 - 0.1);
    expect(kc.ceiling).toBeCloseTo(285, 0);
    expect(kc.titleOdds).toBeGreaterThan(0.5);
    expect(kc.titleOdds + nyj.titleOdds).toBeCloseTo(1, 5);
  });

  it('hands the title to the leader once the season is over', () => {
    const r = pathOdds([{ teamId: 1, points: 10, playerIds: [] }, { teamId: 2, points: 20, playerIds: [] }], players, outlooks, []);
    expect(r.find((t) => t.teamId === 2)!.titleOdds).toBe(1);
  });
});
