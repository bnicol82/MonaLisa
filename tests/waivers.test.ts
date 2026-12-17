import {
  DEFAULT_WAIVERS,
  addClockTime,
  clockRunning,
  clockTimeBetween,
  fmtWaiverTime,
  localParts,
  nextOpenTime,
  nextRunning,
  readWaiverSettings,
  zonedTime,
} from '../src/shared/waivers';

const s = DEFAULT_WAIVERS; // 4 h turns, 8 AM–10 PM Eastern, open Tuesday 8 AM
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3_600_000;

describe('waiver clock', () => {
  it('converts local wall-clock times, across daylight saving', () => {
    expect(iso(zonedTime(2026, 12, 29, 8, 'America/New_York'))).toBe('2026-12-29T13:00:00.000Z'); // EST
    expect(iso(zonedTime(2026, 7, 7, 8, 'America/New_York'))).toBe('2026-07-07T12:00:00.000Z'); // EDT
    expect(iso(zonedTime(2026, 12, 29, 24, 'America/Los_Angeles'))).toBe('2026-12-30T08:00:00.000Z');
    expect(localParts(at('2026-12-29T13:00:00Z'), 'America/New_York')).toMatchObject({ year: 2026, month: 12, day: 29, hour: 8, weekday: 2 });
  });

  it('only runs between 8 AM and 10 PM', () => {
    expect(clockRunning(at('2026-12-29T13:00:00Z'), s)).toBe(true); // 8:00 AM ET
    expect(clockRunning(at('2026-12-30T02:59:00Z'), s)).toBe(true); // 9:59 PM ET
    expect(clockRunning(at('2026-12-30T03:00:00Z'), s)).toBe(false); // 10:00 PM ET
    expect(clockRunning(at('2026-12-29T12:00:00Z'), s)).toBe(false); // 7:00 AM ET
    expect(iso(nextRunning(at('2026-12-30T04:00:00Z'), s))).toBe('2026-12-30T13:00:00.000Z'); // 11 PM → 8 AM
  });

  it('gives each turn four hours of daytime', () => {
    // 8 AM → noon
    expect(iso(addClockTime(at('2026-12-29T13:00:00Z'), 4 * H, s))).toBe('2026-12-29T17:00:00.000Z');
    // 8 PM: two hours tonight, two tomorrow morning → 10 AM
    expect(iso(addClockTime(at('2026-12-30T01:00:00Z'), 4 * H, s))).toBe('2026-12-30T15:00:00.000Z');
    // A turn that starts at 11 PM starts counting at 8 AM → noon
    expect(iso(addClockTime(at('2026-12-30T04:00:00Z'), 4 * H, s))).toBe('2026-12-30T17:00:00.000Z');
    // Daylight saving ends Nov 1, 2026: 8 PM EDT Oct 31 → 10 AM EST Nov 1
    expect(iso(addClockTime(at('2026-11-01T00:00:00Z'), 4 * H, s))).toBe('2026-11-01T15:00:00.000Z');
    expect(clockTimeBetween(at('2026-12-30T01:00:00Z'), at('2026-12-30T15:00:00Z'), s)).toBe(4 * H);
    expect(clockTimeBetween(at('2026-12-30T04:00:00Z'), at('2026-12-30T05:00:00Z'), s)).toBe(0);
  });

  it('opens on the next Tuesday at 8 AM', () => {
    // Week 16 locks Thu Dec 24, 8:15 PM ET; a day later → Tue Dec 29, 8 AM ET.
    expect(iso(nextOpenTime(at('2026-12-26T01:15:00Z') + 24 * H, s))).toBe('2026-12-29T13:00:00.000Z');
    expect(iso(nextOpenTime(at('2026-12-29T13:00:00Z'), s))).toBe('2026-12-29T13:00:00.000Z');
    expect(fmtWaiverTime(at('2026-12-29T13:00:00Z'), s)).toBe('Tue 8:00 AM ET');
  });

  it('falls back to defaults for bad settings', () => {
    expect(readWaiverSettings(null)).toEqual(DEFAULT_WAIVERS);
    expect(readWaiverSettings({ mode: 'open', hoursPerTurn: 0, timeZone: 'Mars/Base', dayStartHour: 23, dayEndHour: 5 })).toEqual({
      ...DEFAULT_WAIVERS,
      mode: 'open',
    });
    expect(readWaiverSettings({ timeZone: 'America/Chicago', rounds: 2 })).toMatchObject({ timeZone: 'America/Chicago', rounds: 2 });
  });
});
