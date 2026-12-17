import { STARTER_SLOTS, defaultBenchSlots, isEligibleForSlot, rosterSize } from '../src/shared/rules';
import { snakeOrder } from '../src/shared/draft';

describe('roster rules', () => {
  it('gives a full 8-manager league 6 roster spots: 4 starters + 2 bench', () => {
    expect(STARTER_SLOTS).toHaveLength(4);
    expect(defaultBenchSlots(8)).toBe(2);
    expect(rosterSize(defaultBenchSlots(8))).toBe(6);
  });

  it('adds a bench spot for each manager below 8', () => {
    expect(defaultBenchSlots(7)).toBe(3);
    expect(defaultBenchSlots(6)).toBe(4);
    expect(defaultBenchSlots(4)).toBe(6);
    expect(defaultBenchSlots(2)).toBe(8);
    // out-of-range sizes are clamped
    expect(defaultBenchSlots(12)).toBe(2);
  });

  it('first starter is QB/RB/WR/TE only', () => {
    for (const pos of ['QB', 'RB', 'WR', 'TE']) expect(isEligibleForSlot(0, [pos])).toBe(true);
    expect(isEligibleForSlot(0, ['K'])).toBe(false);
    expect(isEligibleForSlot(0, ['DEF'])).toBe(false);
  });

  it('other three starters are RB/WR/TE/K/DEF (no QB)', () => {
    for (const slot of [1, 2, 3]) {
      for (const pos of ['RB', 'WR', 'TE', 'K', 'DEF']) expect(isEligibleForSlot(slot, [pos])).toBe(true);
      expect(isEligibleForSlot(slot, ['QB'])).toBe(false);
    }
    expect(isEligibleForSlot(4, ['RB'])).toBe(false);
  });
});

describe('snake draft', () => {
  it('reverses every other round', () => {
    const order = snakeOrder([1, 2, 3], 3).map((s) => s.teamId);
    expect(order).toEqual([1, 2, 3, 3, 2, 1, 1, 2, 3]);
    expect(snakeOrder([1, 2, 3], 2)[4]).toMatchObject({ pickNo: 5, round: 2, pickInRound: 2, teamId: 2 });
  });
});
