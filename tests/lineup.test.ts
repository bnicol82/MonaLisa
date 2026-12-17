import { fillLineup, optimalLineup, sanitizeLineup, validateLineup, type RosterEntry } from '../src/shared/lineup';

const roster: RosterEntry[] = [
  { playerId: 'qb', positions: ['QB'], rank: 5 },
  { playerId: 'rb', positions: ['RB'], rank: 1 },
  { playerId: 'wr', positions: ['WR'], rank: 2 },
  { playerId: 'k', positions: ['K'], rank: 200 },
  { playerId: 'def', positions: ['DEF'], rank: 150 },
  { playerId: 'te', positions: ['TE'], rank: 40 },
];

describe('lineups', () => {
  it('accepts a legal lineup', () => {
    expect(validateLineup(['qb', 'rb', 'k', 'def'], roster)).toEqual([]);
    expect(validateLineup(['wr', null, 'k', null], roster)).toEqual([]);
  });

  it('rejects a QB outside the first slot and K/DEF in the first slot', () => {
    expect(validateLineup(['rb', 'qb', 'k', 'def'], roster)).toHaveLength(1);
    expect(validateLineup(['def', 'rb', 'k', 'wr'], roster)).toHaveLength(1);
  });

  it('rejects duplicates, unknown players and the wrong slot count', () => {
    expect(validateLineup(['qb', 'rb', 'rb', null], roster).join(' ')).toMatch(/only start once/);
    expect(validateLineup(['qb', 'zz', null, null], roster).join(' ')).toMatch(/not on this roster/);
    expect(validateLineup(['qb', 'rb', 'wr'], roster)).toHaveLength(1);
  });

  it('sanitizes players who left the roster', () => {
    expect(sanitizeLineup(['qb', 'gone', 'k', 'def'], roster)).toEqual(['qb', null, 'k', 'def']);
  });

  it('auto-fills with a QB first and best-ranked flex players', () => {
    expect(fillLineup([], roster)).toEqual(['qb', 'rb', 'wr', 'te']);
    expect(fillLineup([null, 'k', null, null], roster)).toEqual(['qb', 'k', 'rb', 'wr']);
  });

  it('finds the best projected lineup, keeping current starters on ties', () => {
    const roster = [
      { playerId: 'qb', positions: ['QB'] },
      { playerId: 'rb', positions: ['RB'] },
      { playerId: 'wr', positions: ['WR'] },
      { playerId: 'te', positions: ['TE'] },
      { playerId: 'k', positions: ['K'] },
      { playerId: 'def', positions: ['DEF'] },
    ];
    // A weak QB sits: the QB/RB/WR/TE slot goes to a skill player (20 + 15 + 9 + 6 = 50 beats 4 + 20 + 15 + 9).
    const proj: Record<string, number> = { qb: 4, rb: 20, wr: 15, te: 6, k: 9, def: 3 };
    const best = optimalLineup(roster, (id) => proj[id] ?? 0);
    expect(new Set(best)).toEqual(new Set(['rb', 'wr', 'te', 'k']));
    expect(['rb', 'wr', 'te']).toContain(best[0]);
    // A good QB starts in the QB/RB/WR/TE slot.
    expect(optimalLineup(roster, (id) => ({ ...proj, qb: 25 })[id] ?? 0)).toEqual(['qb', 'rb', 'wr', 'k']);
    // With equal totals the current arrangement stays put.
    const flat = optimalLineup(roster, () => 1, ['qb', 'te', 'k', 'def']);
    expect(flat).toEqual(['qb', 'te', 'k', 'def']);
    // Not enough eligible players: leftover slots stay empty.
    expect(optimalLineup([{ playerId: 'qb', positions: ['QB'] }], () => 5)).toEqual(['qb', null, null, null]);
  });

  it('leaves players whose games have started where they are', () => {
    const proj: Record<string, number> = { qb: 25, rb: 20, wr: 15, te: 6, k: 9, def: 3 };
    // The weak defense already played (locked starter) and the running back already played on the bench.
    const locked = (id: string) => id === 'def' || id === 'rb';
    const best = optimalLineup(roster, (id) => proj[id] ?? 0, ['te', 'k', 'def', null], locked);
    expect(best[2]).toBe('def');
    expect(best).not.toContain('rb');
    expect(best).toEqual(['qb', 'k', 'def', 'wr']); // the kicker keeps his current slot
    // Auto-fill skips locked bench players too.
    expect(fillLineup(['qb', null, null, null], roster, (id) => id === 'rb')).toEqual(['qb', 'wr', 'te', 'def']);
  });
});
