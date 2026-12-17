/**
 * Fantasy points from a Sleeper stat line and Sleeper-style scoring settings.
 *
 * Sleeper's scoring setting keys match its stat keys (pass_yd, rec, rush_td,
 * fgm_40_49, pts_allow_7_13, ...), so points are the sum of stat × weight.
 * A few keys need help: per-position reception bonuses (bonus_rec_te), yardage
 * milestone bonuses, and defense points/yards-allowed buckets when the stat
 * line only carries the raw totals.
 */

export type ScoringSettings = Record<string, number>;
export type StatLine = Record<string, number | null | undefined>;

const POSITION_REC_BONUS = /^bonus_rec_(qb|rb|wr|te)$/;
const MILESTONE_BONUS = /^bonus_(pass|rush|rec)_yd_(\d+)$/;
const RUSH_REC_MILESTONE = /^bonus_rush_rec_yd_(\d+)$/;
const PASS_CMP_MILESTONE = /^bonus_pass_cmp_(\d+)$/;
const RUSH_ATT_MILESTONE = /^bonus_rush_att_(\d+)$/;
const RANGE_BUCKET = /^(pts|yds)_allow_(\d+)_(\d+)$/;
const OPEN_BUCKET = /^(pts|yds)_allow_(\d+)p$/;

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function hasNumber(stats: StatLine, key: string): boolean {
  return typeof stats[key] === 'number';
}

/** Does `value` fall in the bucket a pts_allow_* / yds_allow_* key describes? */
export function inAllowedBucket(key: string, value: number): boolean | null {
  if (key === 'pts_allow_0') return value === 0;
  const range = RANGE_BUCKET.exec(key);
  if (range) {
    const lo = Number(range[2]);
    const hi = Number(range[3]);
    // Sleeper's first yards bucket is "0_100" meaning fewer than 100.
    if (range[1] === 'yds' && lo === 0) return value < hi;
    return value >= lo && value <= hi;
  }
  const open = OPEN_BUCKET.exec(key);
  if (open) return value >= Number(open[2]);
  return null;
}

function bucketFamily(key: string): 'pts' | 'yds' | null {
  if (key.startsWith('pts_allow_')) return 'pts';
  if (key.startsWith('yds_allow_')) return 'yds';
  return null;
}

/** Value of one scoring key's stat for this player (0 when absent). */
function statFor(key: string, stats: StatLine, positions: readonly string[], derivedBuckets: Set<string>): number {
  const recBonus = POSITION_REC_BONUS.exec(key);
  if (recBonus) {
    return positions.includes(recBonus[1].toUpperCase()) ? num(stats.rec) : 0;
  }

  if (hasNumber(stats, key)) return num(stats[key]);

  const milestone = MILESTONE_BONUS.exec(key);
  if (milestone) {
    const yards = num(stats[`${milestone[1]}_yd`]);
    return yards >= Number(milestone[2]) ? 1 : 0;
  }
  const rushRec = RUSH_REC_MILESTONE.exec(key);
  if (rushRec) return num(stats.rush_yd) + num(stats.rec_yd) >= Number(rushRec[1]) ? 1 : 0;
  const cmp = PASS_CMP_MILESTONE.exec(key);
  if (cmp) return num(stats.pass_cmp) >= Number(cmp[1]) ? 1 : 0;
  const att = RUSH_ATT_MILESTONE.exec(key);
  if (att) return num(stats.rush_att) >= Number(att[1]) ? 1 : 0;

  if (derivedBuckets.has(key)) {
    const family = bucketFamily(key)!;
    const total = stats[`${family}_allow`];
    if (typeof total === 'number') return inAllowedBucket(key, total) ? 1 : 0;
  }
  return 0;
}

/**
 * Bucket keys to derive from raw pts_allow / yds_allow totals: only when the
 * stat line has the total but none of the bucket flags for that family.
 */
function bucketsToDerive(stats: StatLine, scoring: ScoringSettings): Set<string> {
  const out = new Set<string>();
  for (const family of ['pts', 'yds'] as const) {
    const keys = Object.keys(scoring).filter((k) => bucketFamily(k) === family && k !== `${family}_allow`);
    if (keys.length === 0) continue;
    const anyFlagPresent = Object.keys(stats).some(
      (k) => bucketFamily(k) === family && k !== `${family}_allow` && hasNumber(stats, k),
    );
    if (!anyFlagPresent && hasNumber(stats, `${family}_allow`)) keys.forEach((k) => out.add(k));
  }
  return out;
}

export function roundPoints(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Fantasy points for one player's stat line. Missing stats → 0. */
export function computePoints(
  stats: StatLine | null | undefined,
  scoring: ScoringSettings,
  positions: readonly string[] = [],
): number {
  if (!stats) return 0;
  const derived = bucketsToDerive(stats, scoring);
  let total = 0;
  for (const [key, weight] of Object.entries(scoring)) {
    if (!weight) continue;
    total += weight * statFor(key, stats, positions, derived);
  }
  return roundPoints(total);
}

/** Scoring presets for leagues not imported from Sleeper. */
const COMMON: ScoringSettings = {
  pass_yd: 0.04,
  pass_td: 4,
  pass_int: -1,
  pass_2pt: 2,
  rush_yd: 0.1,
  rush_td: 6,
  rush_2pt: 2,
  rec_yd: 0.1,
  rec_td: 6,
  rec_2pt: 2,
  fum_lost: -2,
  fum_rec_td: 6,
  xpm: 1,
  xpmiss: -1,
  fgm_0_19: 3,
  fgm_20_29: 3,
  fgm_30_39: 3,
  fgm_40_49: 4,
  fgm_50p: 5,
  fgmiss: -1,
  def_td: 6,
  def_st_td: 6,
  def_st_ff: 1,
  def_st_fum_rec: 1,
  st_td: 6,
  st_ff: 1,
  st_fum_rec: 1,
  sack: 1,
  int: 2,
  fum_rec: 2,
  ff: 1,
  safe: 2,
  blk_kick: 2,
  pts_allow_0: 10,
  pts_allow_1_6: 7,
  pts_allow_7_13: 4,
  pts_allow_14_20: 1,
  pts_allow_21_27: 0,
  pts_allow_28_34: -1,
  pts_allow_35p: -4,
};

/**
 * Scoring of the Sleeper "Mona Lisa" league (snapshot taken December 2026): full PPR,
 * 6-point passing TDs, -2 per interception thrown, -1 per sack taken. Leagues that
 * import from Sleeper copy the live settings instead.
 */
export const MONA_LISA_SCORING: ScoringSettings = {
  blk_kick: 2,
  def_st_ff: 1,
  def_st_fum_rec: 1,
  def_st_td: 6,
  def_td: 6,
  ff: 1,
  fgm_0_19: 3,
  fgm_20_29: 3,
  fgm_30_39: 3,
  fgm_40_49: 4,
  fgm_50p: 5,
  fgmiss: -1,
  fum_lost: -2,
  fum_rec: 2,
  fum_rec_td: 6,
  int: 2,
  pass_2pt: 2,
  pass_int: -2,
  pass_sack: -1,
  pass_td: 6,
  pass_yd: 0.04,
  pts_allow_0: 10,
  pts_allow_14_20: 1,
  pts_allow_1_6: 7,
  pts_allow_28_34: -1,
  pts_allow_35p: -2,
  pts_allow_7_13: 4,
  rec: 1,
  rec_2pt: 2,
  rec_td: 6,
  rec_yd: 0.1,
  rush_2pt: 2,
  rush_td: 6,
  rush_yd: 0.1,
  sack: 1,
  safe: 2,
  st_ff: 1,
  st_fum_rec: 1,
  st_td: 6,
  xpm: 1,
  xpmiss: -1,
};

export const SCORING_PRESETS = {
  mona_lisa: { label: 'Mona Lisa league (PPR, 6-pt pass TD)', settings: MONA_LISA_SCORING },
  ppr: { label: 'PPR', settings: { ...COMMON, rec: 1 } },
  half_ppr: { label: 'Half PPR', settings: { ...COMMON, rec: 0.5 } },
  standard: { label: 'Standard', settings: { ...COMMON } },
} as const satisfies Record<string, { label: string; settings: ScoringSettings }>;

export type ScoringPreset = keyof typeof SCORING_PRESETS;
export const DEFAULT_SCORING_PRESET: ScoringPreset = 'mona_lisa';

/** Keep only numeric, non-zero scoring weights (Sleeper sends some zeros). */
export function normalizeScoring(raw: Record<string, unknown> | null | undefined): ScoringSettings {
  const out: ScoringSettings = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) out[k] = v;
  }
  return out;
}
