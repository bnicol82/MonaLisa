import type { StatLine } from './scoring.js';

/**
 * A player's box score for one game in fantasy shorthand, one string per part of his game with his main job first:
 * ["10 CAR, 30 YD, 1 TD", "3/4 REC, 22 YD"]. Empty when he has nothing in the box score.
 */
export function gameStatLine(stats: StatLine | null | undefined, position: string): string[] {
  if (!stats) return [];
  const n = (key: string) => {
    const v = Number(stats[key] ?? 0);
    return Number.isFinite(v) ? Math.round(v) : 0;
  };
  /** "2 TD", or nothing for zero. */
  const some = (value: number, unit: string) => (value ? `${value} ${unit}` : null);
  const join = (...parts: (string | null)[]) => parts.filter((p) => p != null).join(', ');

  if (position === 'DEF') {
    if (stats.pts_allow == null && !n('sack') && !n('int')) return [];
    return [
      join(
        stats.pts_allow == null ? null : `${n('pts_allow')} PTS ALLOWED`,
        some(n('sack'), 'SACK'),
        some(n('int'), 'INT'),
        some(n('fum_rec') + n('def_st_fum_rec'), 'FR'),
        some(n('safe'), 'SAFETY'),
        some(n('blk_kick'), 'BLK'),
        some(n('def_td') + n('def_st_td'), 'TD'),
      ),
    ];
  }

  const pass =
    n('pass_att') || n('pass_yd') || n('pass_td')
      ? join(n('pass_att') ? `${n('pass_cmp')}/${n('pass_att')} CMP` : null, `${n('pass_yd')} YD`, some(n('pass_td'), 'TD'), some(n('pass_int'), 'INT'))
      : '';
  const rush =
    n('rush_att') || n('rush_yd') || n('rush_td') ? join(some(n('rush_att'), 'CAR'), `${n('rush_yd')} YD`, some(n('rush_td'), 'TD')) : '';
  // Catches out of targets.
  const rec =
    n('rec_tgt') || n('rec') || n('rec_yd') || n('rec_td')
      ? join(n('rec_tgt') ? `${n('rec')}/${n('rec_tgt')} REC` : some(n('rec'), 'REC'), `${n('rec_yd')} YD`, some(n('rec_td'), 'TD'))
      : '';
  const kick =
    n('fga') || n('fgm') || n('xpa') || n('xpm')
      ? join(
          n('fga') ? `${n('fgm')}/${n('fga')} FG` : some(n('fgm'), 'FG'),
          n('fgm') ? some(n('fgm_lng'), 'LONG') : null,
          n('xpa') ? `${n('xpm')}/${n('xpa')} XP` : some(n('xpm'), 'XP'),
        )
      : '';
  const twoPoint = n('pass_2pt') + n('rush_2pt') + n('rec_2pt');
  const other = join(
    twoPoint > 1 ? `${twoPoint} 2PT CONV` : twoPoint ? '2PT CONV' : null,
    some(n('st_td'), 'RETURN TD'),
    some(n('fum_rec_td'), 'FUM TD'),
    some(n('fum_lost'), 'FUM LOST'),
  );

  const order =
    position === 'QB' ? [pass, rush, rec, kick] : position === 'RB' ? [rush, rec, pass, kick] : position === 'K' ? [kick, pass, rush, rec] : [rec, rush, pass, kick];
  return [...order, other].filter((part) => part !== '');
}
