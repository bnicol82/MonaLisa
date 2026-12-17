import { fillLineup, sanitizeLineup, validateLineup, type RosterEntry } from '../src/shared/lineup';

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
});
