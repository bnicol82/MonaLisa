import { describe, expect, it } from 'vitest';
import { seedChip, seedNote, seedWarnings } from '../src/shared/seeding';
import type { PlayoffMark } from '../src/shared/standings';

const marks: Record<string, PlayoffMark> = {
  PHI: { conference: 'NFC', seed: 1, clinch: '*', label: 'NFC #1 seed · clinched #1 seed' },
  KC: { conference: 'AFC', seed: 1, clinch: 'z', label: 'AFC #1 seed · clinched division' },
  DET: { conference: 'NFC', seed: 2, clinch: 'x', label: 'NFC #2 seed' },
};

describe('rest-risk and bye notes', () => {
  it('flags a clinched #1 seed for Week 18 rest and the Wild Card bye; a current #1 seed only for the bye', () => {
    const regular = { phase: 'regular' as const, marks };
    const phi = seedNote('PHI', regular, 17)!;
    expect(phi).toMatchObject({ rest: true, bye: 'clinched' });
    expect(seedChip(phi, 18)).toMatchObject({ text: '😴 May rest' });
    expect(seedChip(phi, 19)).toMatchObject({ text: '🛋 WC bye', strong: true });
    expect(seedChip(phi, 17)).toBeNull();
    const kc = seedNote('KC', regular, 17)!;
    expect(kc).toMatchObject({ rest: false, bye: 'likely' });
    expect(kc.text).toMatch(/for now/);
    expect(seedChip(kc, 18)).toBeNull();
    expect(seedChip(kc, 19)).toMatchObject({ text: '🛋 WC bye?' });
    expect(seedNote('DET', regular, 17)).toBeNull();
    expect(seedNote('BUF', regular, 17)).toBeNull();
    // After Week 18 locks there's no rest risk left; after the Wild Card round, no bye.
    expect(seedNote('PHI', regular, 19)).toMatchObject({ rest: false, bye: 'clinched' });
    expect(seedNote('PHI', { phase: 'post', marks }, 20)).toBeNull();
    expect(seedNote('PHI', { phase: 'done', marks }, 19)).toBeNull();
  });

  it('adds lineup check lines for starters, leaving a known schedule to the regular check', () => {
    const regular = { phase: 'regular' as const, marks };
    const note = (t: string | null) => seedNote(t, regular, 17);
    const starters = [
      { id: '1', name: 'Jalen Hurts', team: 'PHI' },
      { id: '2', name: 'Patrick Mahomes', team: 'KC' },
      { id: '3', name: 'Jared Goff', team: 'DET' },
    ];
    expect(seedWarnings(starters, note, 18, true)).toEqual([{ playerId: '1', message: 'Jalen Hurts may rest: PHI clinched the #1 seed', severity: 'low' }]);
    expect(seedWarnings(starters, note, 19, false)).toEqual([
      { playerId: '1', message: 'Jalen Hurts has no game: PHI has the Wild Card bye', severity: 'high' },
      { playerId: '2', message: 'Patrick Mahomes may have no game: KC is the #1 seed for now (Wild Card bye)', severity: 'low' },
    ]);
    expect(seedWarnings(starters, note, 19, true)).toEqual([]);
  });
});
