import {
  applyMockPick,
  chooseMockPick,
  createMock,
  mockOnClock,
  mockOutlook,
  mockReport,
  sampleScenarios,
  seededRandom,
  type MockPlayer,
  type MockPool,
  type MockState,
} from '../src/shared/mock';
import { expectedGames, type TeamOutlook } from '../src/shared/outlook';

const WEEKS = [16, 17, 18, 19, 20, 21, 22];
const TEAMS: [string, 'AFC' | 'NFC', number | null, number][] = [
  // team, conference, seed, playoff chance
  ['KC', 'AFC', 1, 1], ['BUF', 'AFC', 2, 1], ['BAL', 'AFC', 3, 0.95], ['HOU', 'AFC', 4, 0.9], ['PIT', 'AFC', 5, 0.8], ['LAC', 'AFC', 6, 0.8], ['DEN', 'AFC', 7, 0.6],
  ['MIA', 'AFC', null, 0.1], ['NYJ', 'AFC', null, 0],
  ['DET', 'NFC', 1, 1], ['PHI', 'NFC', 2, 1], ['LAR', 'NFC', 3, 0.9], ['TB', 'NFC', 4, 0.85], ['MIN', 'NFC', 5, 0.8], ['WAS', 'NFC', 6, 0.75], ['GB', 'NFC', 7, 0.6],
  ['SEA', 'NFC', null, 0.15], ['CHI', 'NFC', null, 0],
];

function outlook(team: string, conference: 'AFC' | 'NFC', seed: number | null, chance: number): TeamOutlook {
  return {
    team,
    conference,
    seed,
    regularWeeks: [16, 17, 18],
    playoffChance: chance,
    winChance: seed ? 0.62 - seed * 0.03 : 0.4,
    playoffWeeks: chance > 0 ? (seed === 1 ? [20, 21, 22] : [19, 20, 21, 22]) : [],
  };
}

function buildPool(): MockPool {
  const outlooks = TEAMS.map(([t, c, s, p]) => outlook(t, c, s, p));
  const games = new Map(outlooks.map((o) => [o.team, expectedGames(o)]));
  const players: MockPlayer[] = [];
  let rank = 1;
  const rand = seededRandom(7);
  for (const [team] of TEAMS) {
    const add = (position: string, perGame: number, n = 1) => {
      for (let i = 0; i < n; i++) {
        const id = `${team}-${position}${i}`;
        players.push({ id, name: id, position, positions: [position], team, status: null, injury: null, rank: rank++, perGame: Math.round((perGame - i * 3 + rand() * 4) * 10) / 10, games: games.get(team)! });
      }
    };
    add('QB', 20);
    add('RB', 15, 2);
    add('WR', 14, 3);
    add('TE', 9);
    add('K', 8);
    add('DEF', 7);
  }
  players.sort((a, b) => b.perGame * b.games - a.perGame * a.games);
  return { leagueName: 'Test', season: 2026, weeks: WEEKS, players, outlooks, teamCount: 8, benchSlots: 2 };
}

function runMock(pool: MockPool, state: MockState, user: (s: MockState) => string | null = () => null): MockState {
  let s = state;
  while (mockOnClock(s)) {
    const slot = mockOnClock(s)!;
    const forced = slot.teamId === s.userTeamId ? user(s) : null;
    const choice = forced ? { playerId: forced, reason: '' } : chooseMockPick(pool, s, slot.teamId === s.userTeamId ? 'analyst' : undefined);
    expect(choice).not.toBeNull();
    s = applyMockPick(s, choice!.playerId, choice!.reason);
  }
  return s;
}

describe('mock drafts', () => {
  const pool = buildPool();

  it('deals out strategies, seats the person and finishes a full draft quickly', () => {
    const state = createMock(pool, { teamCount: 8, slot: 3, seed: 42 });
    expect(state.userTeamId).toBe(3);
    expect(state.teams[2]!.strategy).toBeNull();
    expect(new Set(state.teams.map((t) => t.strategy)).size).toBe(7); // six strategies + the person
    const t0 = Date.now();
    const done = runMock(pool, state);
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(done.picks).toHaveLength(48);
    expect(new Set(done.picks.map((p) => p.playerId)).size).toBe(48);
    const byId = new Map(pool.players.map((p) => [p.id, p]));
    for (const t of done.teams) {
      const roster = done.picks.filter((p) => p.teamId === t.id).map((p) => byId.get(p.playerId)!);
      const count = (pos: string) => roster.filter((p) => p.position === pos).length;
      expect(roster).toHaveLength(6);
      // Sensible rosters: no second kicker or defense, no third QB.
      expect(count('K')).toBeLessThanOrEqual(1);
      expect(count('DEF')).toBeLessThanOrEqual(1);
      expect(count('QB')).toBeLessThanOrEqual(2);
      // Players on teams that are done after week 18 only make sense late, as fill-ins for the regular-season weeks.
      const early = done.picks.filter((p) => p.teamId === t.id && p.pickNo <= 32).map((p) => byId.get(p.playerId)!);
      expect(early.filter((p) => p.team === 'NYJ' || p.team === 'CHI')).toHaveLength(0);
    }
    for (const p of done.picks.filter((p) => p.teamId !== 3)) expect(p.reason).not.toBe('');
  });

  it('values games left, not just points per game', () => {
    // Two players, same points per game: one on a #1 seed, one on a team that's out after week 18.
    const outlooks = [outlook('AAA', 'AFC', 1, 1), outlook('ZZZ', 'AFC', null, 0)];
    const p = (id: string, team: string): MockPlayer => ({ id, name: id, position: 'WR', positions: ['WR'], team, status: null, injury: null, rank: 1, perGame: 15, games: 1 });
    const small: MockPool = { ...pool, outlooks, players: [p('out', 'ZZZ'), p('deep', 'AAA')], teamCount: 2, benchSlots: 8 };
    const state = createMock(small, { teamCount: 2, slot: 2, seed: 1 });
    expect(chooseMockPick(small, state)!.playerId).toBe('deep');
  });

  it('the Stacker loads up on its team and the Hedger spreads out', () => {
    let stackers = 0;
    let stacked = 0;
    let hedgeTeams = 0;
    let hedgers = 0;
    for (const seed of [1, 2, 3]) {
      const done = runMock(pool, createMock(pool, { teamCount: 8, slot: 1, seed }));
      const byId = new Map(pool.players.map((p) => [p.id, p]));
      for (const t of done.teams) {
        const roster = done.picks.filter((p) => p.teamId === t.id).map((p) => byId.get(p.playerId)!);
        if (t.strategy === 'stacker') {
          stackers++;
          stacked += roster.filter((p) => p.team === t.targets[0]).length;
        }
        if (t.strategy === 'hedger') {
          hedgers++;
          hedgeTeams += new Set(roster.map((p) => p.team)).size;
        }
      }
    }
    expect(stacked / stackers).toBeGreaterThanOrEqual(2.5);
    expect(hedgeTeams / hedgers).toBeGreaterThanOrEqual(4.5);
  });

  it('plays the rest of the season out with byes and eliminations', () => {
    const out = sampleScenarios([outlook('KC', 'AFC', 1, 1), outlook('NYJ', 'AFC', null, 0)], WEEKS, 200, seededRandom(3));
    const kc = out.get('KC')!;
    const nyj = out.get('NYJ')!;
    const bit = (w: number) => 1 << WEEKS.indexOf(w);
    // NYJ plays its three regular-season games and nothing else.
    expect([...nyj].every((m) => m === bit(16) + bit(17) + bit(18))).toBe(true);
    // KC never plays Wild Card weekend (bye), always plays the Divisional round, sometimes the Super Bowl.
    expect([...kc].every((m) => !(m & bit(19)) && m & bit(20))).toBe(true);
    const sb = [...kc].filter((m) => m & bit(22)).length;
    expect(sb).toBeGreaterThan(10);
    expect(sb).toBeLessThan(150);
  });

  it('grades a finished mock and projects every team', () => {
    const done = runMock(pool, createMock(pool, { teamCount: 4, slot: 2, seed: 9 }));
    expect(done.picks).toHaveLength(4 * 10); // 4 starters + 6 bench in a 4-team league
    const report = mockReport(pool, done);
    expect(report.teams).toHaveLength(4);
    const outlookByTeam = mockOutlook(pool, done);
    for (const t of done.teams) {
      const o = outlookByTeam.get(t.id)!;
      expect(o.mean).toBeGreaterThan(0);
      expect(o.low).toBeLessThanOrEqual(o.mean);
      expect(o.high).toBeGreaterThanOrEqual(o.mean);
    }
  });

  it('beats a drafter who ignores the playoffs', () => {
    // The person takes the best points-per-game player left every time; the Analyst should still win more often.
    let wins = 0;
    for (const seed of [11, 12, 13, 14]) {
      const naive = (s: MockState) => {
        const taken = new Set(s.picks.map((p) => p.playerId));
        const mine = s.picks.filter((p) => p.teamId === s.userTeamId).length;
        const pool2 = pool.players.filter((p) => !taken.has(p.id) && (mine >= 4 || (p.position !== 'K' && p.position !== 'DEF')));
        return [...pool2].sort((a, b) => b.perGame - a.perGame)[0]!.id;
      };
      const done = runMock(pool, createMock(pool, { teamCount: 8, slot: 4, seed }), naive);
      const o = mockOutlook(pool, done);
      const analyst = done.teams.filter((t) => t.strategy === 'analyst').map((t) => o.get(t.id)!.mean);
      if (Math.max(...analyst) > o.get(4)!.mean) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  });
});
