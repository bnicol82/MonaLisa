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
  subtractClockTime,
  turnSlots,
  fmtSlot,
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

  it('counts clock time backwards across the night', () => {
    // 10 AM: two hours back is 8 AM; four hours back is 8 PM last night.
    expect(iso(subtractClockTime(at('2026-12-30T15:00:00Z'), 2 * H, s))).toBe('2026-12-30T13:00:00.000Z');
    expect(iso(subtractClockTime(at('2026-12-30T15:00:00Z'), 4 * H, s))).toBe('2026-12-30T01:00:00.000Z');
    // From the middle of the night it starts at 10 PM.
    expect(iso(subtractClockTime(at('2026-12-30T05:00:00Z'), 1 * H, s))).toBe('2026-12-30T02:00:00.000Z');
    // It undoes addClockTime.
    for (const start of ['2026-12-29T13:00:00Z', '2026-12-30T01:00:00Z', '2026-12-30T02:30:00Z']) {
      const end = addClockTime(at(start), 6 * H, s);
      expect(clockTimeBetween(subtractClockTime(end, 6 * H, s), end, s)).toBe(6 * H);
    }
  });

  it('fits whole turns into each day and starts the next group the following morning', () => {
    const slots = (openIso: string, n: number, settings = s) =>
      turnSlots(at(openIso), n, settings).map((x) => `${iso(x.start).slice(5, 16)}→${iso(x.end).slice(11, 16)}`);
    // Tuesday 8 AM ET: 8–12, 12–4, 4–8; 8–10 PM can't hold a 4-hour turn, so team 4 goes Wednesday at 8.
    expect(slots('2026-12-29T13:00:00Z', 5)).toEqual([
      '12-29T13:00→17:00',
      '12-29T17:00→21:00',
      '12-29T21:00→01:00',
      '12-30T13:00→17:00',
      '12-30T17:00→21:00',
    ]);
    // Opened at 2 PM: 2–6, 6–10, then 8 AM tomorrow. Opened at 9 PM or overnight: 8 AM tomorrow.
    expect(slots('2026-12-29T19:00:00Z', 3)).toEqual(['12-29T19:00→23:00', '12-29T23:00→03:00', '12-30T13:00→17:00']);
    expect(slots('2026-12-30T02:00:00Z', 1)).toEqual(['12-30T13:00→17:00']);
    expect(slots('2026-12-30T08:00:00Z', 1)).toEqual(['12-30T13:00→17:00']);
    // Turns longer than the day's hours count daytime across nights: 24 h from Tue 8 AM → Wed 6 PM.
    expect(slots('2026-12-29T13:00:00Z', 1, { ...s, hoursPerTurn: 24 })).toEqual(['12-29T13:00→23:00']);
    expect(fmtSlot(at('2026-12-30T13:00:00Z'), at('2026-12-30T17:00:00Z'), s)).toBe('Wed 8 AM–12 PM');
    expect(fmtSlot(at('2026-12-29T19:30:00Z'), at('2026-12-29T23:30:00Z'), s)).toBe('Tue 2:30 PM–6:30 PM');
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
