import { chooseAutopick, pickClockLabel, PICK_CLOCK_OPTIONS, snakeOrder } from '../src/shared/draft';

const p = (playerId: string, position: string) => ({ playerId, positions: [position] });

describe('snake order', () => {
  it('reverses every other round', () => {
    expect(snakeOrder([1, 2, 3], 2).map((s) => s.teamId)).toEqual([1, 2, 3, 3, 2, 1]);
  });
});

describe('pick clock labels', () => {
  it('reads naturally', () => {
    expect(PICK_CLOCK_OPTIONS.map(pickClockLabel)).toEqual([
      'No clock', '30 sec', '1 min', '90 sec', '2 min', '3 min', '5 min', '10 min',
      '1 hour', '2 hours', '3 hours', '4 hours', '6 hours', '8 hours', '12 hours', '24 hours', '48 hours',
    ]);
  });
});

describe('autopick', () => {
  it('takes the best available player for an empty roster', () => {
    expect(chooseAutopick([], [p('QB1', 'QB'), p('RB1', 'RB')])?.playerId).toBe('QB1');
  });

  it('fills open starting spots before stacking a position', () => {
    // A QB already holds the only QB-eligible slot, so a second QB can't start.
    expect(chooseAutopick([p('QB1', 'QB')], [p('QB2', 'QB'), p('WR1', 'WR')])?.playerId).toBe('WR1');
    // Kickers and defenses can start in the flex spots.
    const roster = [p('QB1', 'QB'), p('RB1', 'RB'), p('WR1', 'WR')];
    expect(chooseAutopick(roster, [p('QB2', 'QB'), p('K1', 'K')])?.playerId).toBe('K1');
  });

  it('avoids a third QB or a second kicker on the bench', () => {
    const roster = [p('QB1', 'QB'), p('RB1', 'RB'), p('WR1', 'WR'), p('K1', 'K'), p('QB2', 'QB')];
    expect(chooseAutopick(roster, [p('QB3', 'QB'), p('K2', 'K'), p('TE1', 'TE')])?.playerId).toBe('TE1');
    // If nothing else is left, it still picks someone.
    expect(chooseAutopick(roster, [p('QB3', 'QB')])?.playerId).toBe('QB3');
    expect(chooseAutopick(roster, [])).toBeNull();
  });
});
