import { SCORING_PRESETS, computePoints, inAllowedBucket, normalizeScoring } from '../src/shared/scoring';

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
