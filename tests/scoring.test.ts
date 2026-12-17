import { readFileSync } from 'node:fs';
import { MONA_LISA_SCORING, SCORING_PRESETS, computePoints, inAllowedBucket, normalizeScoring } from '../src/shared/scoring';

const ppr = SCORING_PRESETS.ppr.settings;

describe('computePoints', () => {
  it('scores a PPR receiver line', () => {
    // 8 rec, 112 yds, 1 TD, 1 fumble lost = 8 + 11.2 + 6 - 2
    expect(computePoints({ rec: 8, rec_yd: 112, rec_td: 1, fum_lost: 1, rec_tgt: 11 }, ppr, ['WR'])).toBe(23.2);
  });

  it('scores a quarterback line', () => {
    // 300 pass yds (12) + 2 TD (8) - 1 INT + 25 rush yds (2.5)
    expect(computePoints({ pass_yd: 300, pass_td: 2, pass_int: 1, rush_yd: 25 }, ppr, ['QB'])).toBe(21.5);
  });

  it('returns 0 for missing stats', () => {
    expect(computePoints(undefined, ppr)).toBe(0);
    expect(computePoints({}, ppr)).toBe(0);
  });

  it('applies position reception bonuses only to that position', () => {
    const tePremium = { ...ppr, bonus_rec_te: 0.5 };
    expect(computePoints({ rec: 6 }, tePremium, ['TE'])).toBe(9);
    expect(computePoints({ rec: 6 }, tePremium, ['WR'])).toBe(6);
  });

  it('derives yardage milestone bonuses when the stat line lacks them', () => {
    const s = { rush_yd: 0.1, bonus_rush_yd_100: 3 };
    expect(computePoints({ rush_yd: 104 }, s, ['RB'])).toBe(13.4);
    expect(computePoints({ rush_yd: 99 }, s, ['RB'])).toBe(9.9);
    // explicit flag from Sleeper wins
    expect(computePoints({ rush_yd: 99, bonus_rush_yd_100: 1 }, s, ['RB'])).toBe(12.9);
  });

  it('uses defense bucket flags when present', () => {
    expect(computePoints({ pts_allow_7_13: 1, pts_allow: 10, sack: 3, int: 1 }, ppr, ['DEF'])).toBe(4 + 3 + 2);
  });

  it('derives defense buckets from points allowed when flags are absent', () => {
    expect(computePoints({ pts_allow: 0 }, ppr, ['DEF'])).toBe(10);
    expect(computePoints({ pts_allow: 17 }, ppr, ['DEF'])).toBe(1);
    expect(computePoints({ pts_allow: 38 }, ppr, ['DEF'])).toBe(-4);
  });

  it('scores kickers by distance', () => {
    expect(computePoints({ fgm_30_39: 1, fgm_50p: 1, xpm: 3, fgmiss: 1 }, ppr, ['K'])).toBe(3 + 5 + 3 - 1);
  });
});

describe('Mona Lisa league scoring', () => {
  it('uses 6-point passing TDs, -2 INTs and -1 per sack taken', () => {
    // Real 2026 Week 14 line: 256 pass yds, 4 pass TD, 1 INT, 49 rush yds, 1 rush TD → 43.14
    const allen = { pass_yd: 256, pass_td: 4, pass_int: 1, rush_yd: 49, rush_td: 1 };
    expect(computePoints(allen, MONA_LISA_SCORING, ['QB'])).toBe(43.14);
    expect(computePoints({ pass_sack: 3 }, MONA_LISA_SCORING, ['QB'])).toBe(-3);
  });

  it('caps the 35+ points-allowed penalty at -2 and scores 21–27 as 0', () => {
    expect(computePoints({ pts_allow: 41, pts_allow_35p: 1 }, MONA_LISA_SCORING, ['DEF'])).toBe(-2);
    expect(computePoints({ pts_allow: 24, pts_allow_21_27: 1 }, MONA_LISA_SCORING, ['DEF'])).toBe(0);
  });
});

describe('buckets and settings', () => {
  it('reads Sleeper bucket keys', () => {
    expect(inAllowedBucket('pts_allow_0', 0)).toBe(true);
    expect(inAllowedBucket('pts_allow_1_6', 6)).toBe(true);
    expect(inAllowedBucket('pts_allow_35p', 35)).toBe(true);
    expect(inAllowedBucket('yds_allow_0_100', 100)).toBe(false);
    expect(inAllowedBucket('yds_allow_100_199', 100)).toBe(true);
    expect(inAllowedBucket('rec', 1)).toBeNull();
  });

  it('drops zero and non-numeric weights', () => {
    expect(normalizeScoring({ rec: 1, pass_td: 4, bonus_rec_te: 0, foo: 'x' })).toEqual({ rec: 1, pass_td: 4 });
  });
});

describe('real Sleeper stat lines', () => {
  // A sample of the 2026 Week 14 response from /v1/stats/nfl/regular/2026/14 (QBs, RBs,
  // receivers, kickers, defenses). Each line carries Sleeper's own `pts_ppr`, computed with
  // Sleeper's default PPR scoring; the engine must reproduce it exactly.
  const sample = JSON.parse(
    readFileSync(new URL('./fixtures/sleeper-stats-2026-regular-w14-sample.json', import.meta.url), 'utf8'),
  ) as Record<string, Record<string, number>>;
  const sleeperDefaultPpr = {
    ...MONA_LISA_SCORING,
    pass_td: 4,
    pass_int: -1,
    pass_sack: 0,
    pts_allow_21_27: 0,
    pts_allow_35p: -4,
  };

  it('matches Sleeper’s pts_ppr for every player in the sample', () => {
    const entries = Object.entries(sample);
    expect(entries.length).toBeGreaterThan(20);
    for (const [id, line] of entries) {
      const positions = /^[A-Z]{2,3}$/.test(id) ? ['DEF'] : [];
      expect(computePoints(line, sleeperDefaultPpr, positions), id).toBeCloseTo(line.pts_ppr, 2);
    }
  });
});
