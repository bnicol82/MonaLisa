import { describe, expect, it } from 'vitest';
import { draftName, ordinal, pickAnnouncement } from '../src/shared/announce';

const base = { totalPicks: 40, season: 2026, leagueName: 'Family Affairs' };

describe('pick announcements', () => {
  it('reads like the NFL draft', () => {
    const a = pickAnnouncement({ ...base, pickNo: 5, teamName: 'The Smiling Sfumatos', player: { name: 'Lamar Jackson', position: 'QB', team: 'BAL' } });
    expect(a.text).toBe('With the fifth pick in the 2026 Family Affairs Draft, The Smiling Sfumatos select Lamar Jackson, quarterback, Baltimore Ravens.');
    expect(a.tag).toBeNull();
  });
  it('handles singular names, defenses, free agents, autopicks and the last pick', () => {
    expect(pickAnnouncement({ ...base, pickNo: 12, teamName: 'Bar None', player: { name: 'Bills', position: 'DEF', team: 'BUF' } }).text).toBe(
      'With the 12th pick in the 2026 Family Affairs Draft, Bar None selects the Buffalo Bills defense.',
    );
    expect(pickAnnouncement({ ...base, pickNo: 3, teamName: 'X', player: { name: 'Joe', position: 'WR', team: null }, auto: true })).toMatchObject({
      detail: 'wide receiver, free agent',
      tag: 'Auto pick',
    });
    const last = pickAnnouncement({ ...base, pickNo: 40, teamName: 'Easels', player: { name: 'Kicker Guy', position: 'K', team: 'KC' } });
    expect(last.lead).toBe('With the final pick in the 2026 Family Affairs Draft,');
    expect(last.tag).toBe('Mr. Irrelevant');
  });
  it('names the draft and counts', () => {
    expect(draftName(2026, 'Mona Lisa')).toBe('2026 Mona Lisa Draft');
    expect(draftName(2026, '2026 Family Draft')).toBe('2026 Family Draft');
    expect([1, 10, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual(['first', 'tenth', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st']);
  });
});
