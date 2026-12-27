import { describe, expect, it } from 'vitest';
import { gameStatLine } from '../src/shared/statline.js';

describe('game stat lines', () => {
  it('puts a player’s main job first', () => {
    const stats = { rush_att: 10, rush_yd: 30, rec: 3, rec_tgt: 3, rec_yd: 22, rec_td: 1 };
    expect(gameStatLine(stats, 'RB')).toEqual(['10 CAR, 30 YD', '3/3 REC, 22 YD, 1 TD']);
    expect(gameStatLine(stats, 'WR')).toEqual(['3/3 REC, 22 YD, 1 TD', '10 CAR, 30 YD']);
    expect(gameStatLine({ pass_cmp: 28, pass_att: 46, pass_yd: 311, pass_td: 1, pass_int: 2, rush_att: 1, rush_2pt: 1, fum_lost: 1 }, 'QB')).toEqual([
      '28/46 CMP, 311 YD, 1 TD, 2 INT',
      '1 CAR, 0 YD',
      '2PT CONV, 1 FUM LOST',
    ]);
  });

  it('covers kickers and defenses', () => {
    expect(gameStatLine({ fga: 4, fgm: 3, fgm_lng: 44, xpa: 2, xpm: 2 }, 'K')).toEqual(['3/4 FG, 44 LONG, 2/2 XP']);
    expect(gameStatLine({ fga: 1, xpa: 1, xpm: 0 }, 'K')).toEqual(['0/1 FG, 0/1 XP']);
    // "td" on a defense's line is the whole team's touchdowns, not the defense's.
    expect(gameStatLine({ pts_allow: 16, sack: 1, int: 4, fum_rec: 1, def_st_fum_rec: 1, def_td: 1, td: 4 }, 'DEF')).toEqual([
      '16 PTS ALLOWED, 1 SACK, 4 INT, 2 FR, 1 TD',
    ]);
    expect(gameStatLine({ pts_allow: 0 }, 'DEF')).toEqual(['0 PTS ALLOWED']);
  });

  it('shows targets without a catch, losses, and nothing for an empty box score', () => {
    expect(gameStatLine({ rec_tgt: 2 }, 'TE')).toEqual(['0/2 REC, 0 YD']);
    expect(gameStatLine({ rush_att: 2, rush_yd: -3 }, 'RB')).toEqual(['2 CAR, -3 YD']);
    expect(gameStatLine({ gp: 1, off_snp: 12 }, 'WR')).toEqual([]);
    expect(gameStatLine(undefined, 'WR')).toEqual([]);
  });
});
