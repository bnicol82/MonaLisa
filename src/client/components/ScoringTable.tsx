import type { ScoringSettings } from '../../shared/scoring';

/** Friendly names for common Sleeper scoring keys; unknown keys show as-is. */
const LABELS: Record<string, string> = {
  pass_yd: 'Passing yard',
  pass_td: 'Passing TD',
  pass_int: 'Interception thrown',
  pass_2pt: 'Passing 2-pt',
  pass_sack: 'Sacked (QB)',
  rush_yd: 'Rushing yard',
  rush_td: 'Rushing TD',
  rush_2pt: 'Rushing 2-pt',
  rec: 'Reception',
  rec_yd: 'Receiving yard',
  rec_td: 'Receiving TD',
  rec_2pt: 'Receiving 2-pt',
  bonus_rec_te: 'TE reception bonus',
  bonus_rec_rb: 'RB reception bonus',
  bonus_rec_wr: 'WR reception bonus',
  fum_lost: 'Fumble lost',
  fum: 'Fumble',
  fum_rec_td: 'Fumble recovery TD',
  xpm: 'PAT made',
  xpmiss: 'PAT missed',
  fgm: 'FG made',
  fgm_0_19: 'FG 0–19',
  fgm_20_29: 'FG 20–29',
  fgm_30_39: 'FG 30–39',
  fgm_40_49: 'FG 40–49',
  fgm_50p: 'FG 50+',
  fgm_yds: 'FG yards',
  fgmiss: 'FG missed',
  def_td: 'Defense TD',
  def_st_td: 'Special teams TD (DEF)',
  def_st_ff: 'Special teams forced fumble (DEF)',
  def_st_fum_rec: 'Special teams fumble recovery (DEF)',
  st_td: 'Special teams TD',
  st_ff: 'Special teams forced fumble',
  st_fum_rec: 'Special teams fumble recovery',
  sack: 'Sack',
  int: 'Interception',
  fum_rec: 'Fumble recovery',
  ff: 'Forced fumble',
  safe: 'Safety',
  blk_kick: 'Blocked kick',
  pts_allow_0: 'Points allowed 0',
  pts_allow_1_6: 'Points allowed 1–6',
  pts_allow_7_13: 'Points allowed 7–13',
  pts_allow_14_20: 'Points allowed 14–20',
  pts_allow_21_27: 'Points allowed 21–27',
  pts_allow_28_34: 'Points allowed 28–34',
  pts_allow_35p: 'Points allowed 35+',
};

export function ScoringTable({ scoring }: { scoring: ScoringSettings }) {
  const entries = Object.entries(scoring).sort(([a], [b]) => {
    const ia = Object.keys(LABELS).indexOf(a);
    const ib = Object.keys(LABELS).indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || a.localeCompare(b);
  });
  if (entries.length === 0) return <p className="muted">No scoring rules.</p>;
  return (
    <table className="table compact scoring-table">
      <tbody>
        {entries.map(([key, value]) => (
          <tr key={key}>
            <td>
              {LABELS[key] ?? key}
              {LABELS[key] ? <span className="muted small"> {key}</span> : null}
            </td>
            <td className="num">{value > 0 ? `+${value}` : value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
