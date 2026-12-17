import { computeStandings, fmtRecord, type NflGame } from '../src/shared/standings';
import { teamPointsFromRows } from '../src/server/sleeper';

let id = 0;
/** A final game: `away` scored `a`, `home` scored `h`. */
const g = (week: number, away: string, a: number, home: string, h: number): NflGame => ({
  id: String(++id),
  week,
  date: null,
  home,
  away,
  status: 'complete',
  homePts: h,
  awayPts: a,
});
const upcoming = (week: number, away: string, home: string): NflGame => ({
  id: String(++id),
  week,
  date: null,
  home,
  away,
  status: 'pre_game',
  homePts: null,
  awayPts: null,
});
const win = (week: number, winner: string, loser: string, margin = 7) => g(week, loser, 10, winner, 10 + margin);

/** An NFC where the South winner (2-1) has a worse record than all three wild cards (4-1). */
function nfcSeason(): NflGame[] {
  return [
    // West: SF 3-0, SEA 2-1 (+2 wins vs the AFC), LAR 1-2, ARI 0-3
    win(1, 'SF', 'SEA', 10), win(2, 'SF', 'LAR', 10), win(3, 'SF', 'ARI', 10),
    win(4, 'SEA', 'LAR'), win(5, 'SEA', 'ARI'), win(6, 'LAR', 'ARI'),
    // North: CHI 3-0, DET 2-1 (+2), MIN 1-2, GB 0-3
    win(1, 'CHI', 'DET', 7), win(2, 'CHI', 'MIN', 7), win(3, 'CHI', 'GB', 7),
    win(4, 'DET', 'MIN'), win(5, 'DET', 'GB'), win(6, 'MIN', 'GB'),
    // East: DAL 3-0, NYG 2-1 (+2), PHI 1-2, WAS 0-3
    win(1, 'DAL', 'NYG', 3), win(2, 'DAL', 'PHI', 3), win(3, 'DAL', 'WAS', 3),
    win(4, 'NYG', 'PHI'), win(5, 'NYG', 'WAS'), win(6, 'PHI', 'WAS'),
    // South: CAR 2-1 wins it
    win(1, 'CAR', 'ATL'), win(2, 'CAR', 'NO'), win(3, 'TB', 'CAR'), win(4, 'ATL', 'TB'), win(5, 'NO', 'TB'),
    // Wild cards pad their records outside the conference.
    win(7, 'SEA', 'BUF', 14), win(8, 'SEA', 'BUF', 14),
    win(7, 'DET', 'MIA', 10), win(8, 'DET', 'MIA', 10),
    win(7, 'NYG', 'NE', 3), win(8, 'NYG', 'NE', 3),
  ];
}

describe('NFL standings', () => {
  it('seeds the four division winners first, then the best three other teams', () => {
    const s = computeStandings([...nfcSeason(), upcoming(18, 'ARI', 'LAR')]);
    expect(s.phase).toBe('regular');
    const nfc = s.conferences.find((c) => c.name === 'NFC')!.rows;
    // SF, CHI, DAL are all 3-0 and 3-0 in the conference: point differential decides.
    expect(nfc.slice(0, 4).map((r) => r.team)).toEqual(['SF', 'CHI', 'DAL', 'CAR']);
    expect(nfc.slice(4, 7).map((r) => r.team).sort()).toEqual(['DET', 'NYG', 'SEA']);
    expect(nfc[3]).toMatchObject({ team: 'CAR', seed: 4, status: 'division', divRank: 1 });
    expect(fmtRecord(nfc[3]!.record)).toBe('2-1');
    const sea = nfc.find((r) => r.team === 'SEA')!;
    expect(sea).toMatchObject({ status: 'wildcard', divRank: 2, pf: 10 + 17 + 17 + 24 + 24, pa: 20 + 10 + 10 + 10 + 10 });
    expect(fmtRecord(sea.record)).toBe('4-1');
    expect(fmtRecord(sea.div)).toBe('2-1');
    expect(fmtRecord(sea.conf)).toBe('2-1');
    expect(sea.streak).toBe('W4');
    expect(sea.last5).toBe('LWWWW');
    // LAR (1-2, one game left) can't catch the 4-1 wild cards; SEA can't be caught by more than two others.
    expect(nfc.find((r) => r.team === 'LAR')).toMatchObject({ remaining: 1, clinch: 'e', status: 'out' });
    expect(sea.clinch).toBe('x');
    // SF has the division (its rivals can't reach 3-0) but not the #1 seed (CHI and DAL are 3-0 too).
    expect(nfc[0]!.clinch).toBe('z');

    // Every team in playoff position gets a mark for its players.
    expect(Object.keys(s.marks).filter((t) => s.marks[t]!.conference === 'NFC').sort()).toEqual(
      ['CAR', 'CHI', 'DAL', 'DET', 'NYG', 'SEA', 'SF'],
    );
    expect(s.marks.SF).toMatchObject({ seed: 1, label: expect.stringMatching(/^NFC #1 seed/) });
  });

  it('breaks a division tie head-to-head', () => {
    // LAR and SEA both 2-1; LAR won the game between them.
    const games = [win(1, 'SF', 'SEA'), win(2, 'LAR', 'SEA'), win(3, 'SEA', 'ARI'), win(4, 'SF', 'LAR'), win(5, 'LAR', 'ARI')];
    const west = computeStandings(games).conferences.find((c) => c.name === 'NFC')!.rows.filter((r) => r.division === 'NFC West');
    expect(west.sort((a, b) => a.divRank - b.divRank).map((r) => r.team)).toEqual(['SF', 'LAR', 'SEA', 'ARI']);
  });

  it('marks clinched and eliminated teams only when nothing can change it', () => {
    // SF is 3-0 with one game left; its rivals are 0-3 at best 1-3.
    const games = [
      win(1, 'SF', 'SEA'), win(2, 'SF', 'LAR'), win(3, 'SF', 'ARI'),
      win(1, 'CHI', 'DET'), win(2, 'CHI', 'MIN'), win(3, 'CHI', 'GB'),
      upcoming(4, 'SEA', 'SF'), upcoming(4, 'DET', 'CHI'),
    ];
    const nfc = computeStandings(games).conferences.find((c) => c.name === 'NFC')!.rows;
    expect(nfc.find((r) => r.team === 'SF')!.clinch).toBe('z');
    expect(nfc.find((r) => r.team === 'SEA')!.clinch).toBeNull();
  });

  it('follows the postseason: losers are out, the rest stay marked', () => {
    const season = [...nfcSeason()];
    // The Wild Card round: #7 beats #2, #4 loses to #5.
    const s0 = computeStandings(season);
    expect(s0.phase).toBe('post');
    const nfc0 = s0.conferences.find((c) => c.name === 'NFC')!.rows;
    expect(nfc0.map((r) => r.clinch).slice(0, 8)).toEqual(['*', 'z', 'z', 'z', 'x', 'x', 'x', 'e']);
    const [s2, s4, s5, s7] = [nfc0[1]!.team, nfc0[3]!.team, nfc0[4]!.team, nfc0[6]!.team];
    const post = [win(19, s7, s2), win(19, s5, s4), upcoming(20, s7, nfc0[0]!.team)];
    const s = computeStandings([...season, ...post]);
    expect(s.phase).toBe('post');
    const nfc = s.conferences.find((c) => c.name === 'NFC')!.rows;
    expect(nfc.find((r) => r.team === s2)).toMatchObject({ alive: false, outIn: 'Wild Card' });
    expect(nfc.find((r) => r.team === s7)).toMatchObject({ alive: true, outIn: null });
    expect(s.marks[s2]).toBeUndefined();
    expect(s.marks[s4]).toBeUndefined();
    expect(s.marks[s7]!.label).toMatch(/still alive$/);
    expect(Object.keys(s.marks).filter((t) => s.marks[t]!.conference === 'NFC')).toHaveLength(5);
  });
});

describe('team points from Sleeper weekly stats', () => {
  it('adds touchdowns, kicks, two-point tries and safeties', () => {
    const pts = teamPointsFromRows([
      // A 49ers pick-six game: 5 TDs (one by the defense) and 5 extra points = 35.
      { player_id: 'SF', team: 'SF', stats: { td: 5, def_td: 1, pts_allow: 10 } },
      { player_id: 'k1', team: 'SF', stats: { xpm: 5 } },
      // Vikings: 1 TD, 1 FG, 1 XP, a safety and a two-point run = 14.
      { player_id: 'MIN', team: 'MIN', stats: { td: 1, safe: 1, pts_allow: 29 } },
      { player_id: 'k2', team: 'MIN', stats: { fgm: 1, xpm: 1 } },
      { player_id: 'rb', team: 'MIN', stats: { rush_2pt: 1, rush_yd: 80 } },
      // A shutout still shows up as 0.
      { player_id: 'NYJ', team: 'NYJ', stats: { td: 0 } },
      { player_id: 'x', team: 'TBD', stats: { xpm: 3 } },
    ]);
    expect(pts).toEqual({ SF: 35, MIN: 14, NYJ: 0 });
  });
});
