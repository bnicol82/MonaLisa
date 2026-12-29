import { droppedFor, moveHistory, moveHow, type LeagueTransaction } from '../src/shared/transactions';

const row = (id: number, teamId: number, type: string, add: string | null, drop: string | null, createdAt: string): LeagueTransaction => ({
  id, teamId, type, addPlayerId: add, dropPlayerId: drop, createdAt,
});

describe('moveHistory', () => {
  it('lists moves newest first, with a trade as one entry', () => {
    const history = moveHistory([
      row(6, 1, 'waiver_add_drop', 'A', 'B', '2026-12-29T15:04:00.100Z'),
      row(5, 2, 'trade', 'X', null, '2026-12-23T12:00:00.000Z'),
      row(4, 1, 'trade', 'Y', null, '2026-12-23T12:00:00.000Z'),
      row(3, 2, 'trade', 'Z', null, '2026-12-23T12:00:00.000Z'),
      row(2, 3, 'commish_drop', null, 'C', '2026-12-22T12:00:00.000Z'),
      row(1, 3, 'add', 'D', null, '2026-12-21T12:00:00.000Z'),
    ]);
    expect(history).toEqual([
      { kind: 'move', id: 6, at: '2026-12-29T15:04:00.100Z', teamId: 1, how: 'Waiver claim', addPlayerId: 'A', dropPlayerId: 'B' },
      { kind: 'trade', id: 5, at: '2026-12-23T12:00:00.000Z', sides: [{ teamId: 2, got: ['X', 'Z'] }, { teamId: 1, got: ['Y'] }] },
      { kind: 'move', id: 2, at: '2026-12-22T12:00:00.000Z', teamId: 3, how: 'By the commissioner', addPlayerId: null, dropPlayerId: 'C' },
      { kind: 'move', id: 1, at: '2026-12-21T12:00:00.000Z', teamId: 3, how: 'Free agent move', addPlayerId: 'D', dropPlayerId: null },
    ]);
  });

  it('keeps separate trades apart', () => {
    const history = moveHistory([
      row(4, 1, 'trade', 'A', null, '2026-12-24T12:00:00.000Z'),
      row(3, 2, 'trade', 'B', null, '2026-12-24T12:00:00.000Z'),
      row(2, 1, 'trade', 'C', null, '2026-12-23T12:00:00.000Z'),
      row(1, 2, 'trade', 'D', null, '2026-12-23T12:00:00.000Z'),
    ]);
    expect(history.map((h) => h.kind === 'trade' && h.sides.length)).toEqual([2, 2]);
  });

  it('says how a move was made', () => {
    expect(['waiver_add', 'commish_add_drop', 'drop'].map(moveHow)).toEqual(['Waiver claim', 'By the commissioner', 'Free agent move']);
  });
});

describe('droppedFor', () => {
  const pick = { teamId: 1, at: '2026-12-29T15:04:00.000Z', playerId: 'A' };

  it('finds the drop saved with a waiver pick', () => {
    expect(droppedFor(pick, [row(1, 1, 'waiver_add_drop', 'A', 'B', '2026-12-29T15:04:00.200Z')])).toBe('B');
    expect(droppedFor(pick, [row(1, 1, 'commish_add_drop', 'A', 'B', '2026-12-29T15:04:00.200Z')])).toBe('B');
  });

  it('is null when nobody was dropped, and undefined when there is no record', () => {
    expect(droppedFor(pick, [row(1, 1, 'waiver_add', 'A', null, '2026-12-29T15:04:00.200Z')])).toBeNull();
    expect(droppedFor(pick, [])).toBeUndefined();
    expect(droppedFor({ teamId: 1, at: pick.at }, [row(1, 1, 'waiver_add', 'A', null, pick.at)])).toBeUndefined();
  });

  it('ignores other teams, trades, and the same player picked up at another time', () => {
    const rows = [
      row(4, 1, 'waiver_add_drop', 'A', 'LATER', '2026-12-29T18:00:00.000Z'),
      row(3, 2, 'waiver_add_drop', 'A', 'OTHER', '2026-12-29T15:04:00.100Z'),
      row(2, 1, 'trade', 'A', null, '2026-12-29T15:04:00.000Z'),
    ];
    expect(droppedFor(pick, rows)).toBeUndefined();
    expect(droppedFor(pick, [...rows, row(1, 1, 'waiver_add_drop', 'A', 'B', '2026-12-29T15:04:00.300Z')])).toBe('B');
  });
});
