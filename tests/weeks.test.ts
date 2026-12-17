import {
  DEFAULT_START_WEEK,
  defaultLockTime,
  leagueWeeks,
  seasonKickoffThursday,
  toSleeperWeek,
  weekLabel,
} from '../src/shared/weeks';

describe('weeks', () => {
  it('defaults to week 16 and runs through the Super Bowl', () => {
    expect(DEFAULT_START_WEEK).toBe(16);
    expect(leagueWeeks(16)).toEqual([16, 17, 18, 19, 20, 21, 22]);
  });

  it('labels postseason rounds', () => {
    expect(weekLabel(17)).toBe('Week 17');
    expect(weekLabel(19)).toBe('Wild Card');
    expect(weekLabel(22)).toBe('Super Bowl');
  });

  it('maps postseason weeks onto Sleeper post weeks', () => {
    expect(toSleeperWeek(18)).toEqual({ seasonType: 'regular', week: 18 });
    expect(toSleeperWeek(19)).toEqual({ seasonType: 'post', week: 1 });
    expect(toSleeperWeek(22)).toEqual({ seasonType: 'post', week: 4 });
    expect(() => toSleeperWeek(23)).toThrow();
  });

  it('finds the NFL kickoff Thursday', () => {
    expect(seasonKickoffThursday(2025).toISOString().slice(0, 10)).toBe('2025-09-04');
    expect(seasonKickoffThursday(2026).toISOString().slice(0, 10)).toBe('2026-09-10');
  });

  it('estimates first kickoffs in US Eastern time', () => {
    // 2025 season: week 16 TNF Dec 18, 8:15pm EST; Super Bowl LX Feb 8, 2026, 6:30pm EST.
    expect(defaultLockTime(2025, 16).toISOString()).toBe('2025-12-19T01:15:00.000Z');
    expect(defaultLockTime(2025, 1).toISOString()).toBe('2025-09-05T00:15:00.000Z'); // EDT
    expect(defaultLockTime(2025, 18).toISOString()).toBe('2026-01-03T21:30:00.000Z');
    expect(defaultLockTime(2025, 19).toISOString()).toBe('2026-01-10T21:30:00.000Z');
    expect(defaultLockTime(2025, 21).toISOString()).toBe('2026-01-25T20:00:00.000Z');
    expect(defaultLockTime(2025, 22).toISOString()).toBe('2026-02-08T23:30:00.000Z');
    // 2026 season: Super Bowl LXI is Feb 14, 2027.
    expect(defaultLockTime(2026, 22).toISOString().slice(0, 10)).toBe('2027-02-14');
  });
});
