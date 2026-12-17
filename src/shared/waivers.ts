/**
 * Weekly waivers: once a week's games are done, teams take turns picking up players, worst
 * record first. Each team gets a whole turn of a few hours during the day (8 AM–10 PM in the
 * league's time zone by default): as many turns as fit run back to back, and the next group of
 * teams starts the following morning.
 */

export type WaiverMode = 'waivers' | 'open';

export interface WaiverSettings {
  /** 'waivers': turn-based each week. 'open': anyone, any time, first come first served. */
  mode: WaiverMode;
  hoursPerTurn: number;
  /** The clock runs from dayStartHour to dayEndHour, local time (0–24). */
  dayStartHour: number;
  dayEndHour: number;
  timeZone: string;
  /** Waivers open on this weekday (0 = Sunday) at this hour, after the week's games. */
  openDay: number;
  openHour: number;
  /** Times through the order each week. */
  rounds: number;
}

/** The daily hours a clock runs in (waiver turns, and slow-draft picks when paused overnight). */
export type ClockWindow = Pick<WaiverSettings, 'dayStartHour' | 'dayEndHour' | 'timeZone'>;

export const DEFAULT_WAIVERS: WaiverSettings = {
  mode: 'waivers',
  hoursPerTurn: 4,
  dayStartHour: 8,
  dayEndHour: 22,
  timeZone: 'America/New_York',
  openDay: 2,
  openHour: 8,
  rounds: 1,
};

export const WAIVER_TIME_ZONES: readonly { id: string; label: string; abbr: string }[] = [
  { id: 'America/New_York', label: 'Eastern', abbr: 'ET' },
  { id: 'America/Chicago', label: 'Central', abbr: 'CT' },
  { id: 'America/Denver', label: 'Mountain', abbr: 'MT' },
  { id: 'America/Phoenix', label: 'Arizona', abbr: 'MST' },
  { id: 'America/Los_Angeles', label: 'Pacific', abbr: 'PT' },
  { id: 'America/Anchorage', label: 'Alaska', abbr: 'AKT' },
  { id: 'Pacific/Honolulu', label: 'Hawaii', abbr: 'HT' },
];

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const isZone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || !tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const int = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : fallback;

/** Settings from storage, with defaults for anything missing or invalid. */
export function readWaiverSettings(raw: unknown): WaiverSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<WaiverSettings>;
  const start = int(r.dayStartHour, 0, 23, DEFAULT_WAIVERS.dayStartHour);
  const end = int(r.dayEndHour, 1, 24, DEFAULT_WAIVERS.dayEndHour);
  return {
    mode: r.mode === 'open' ? 'open' : 'waivers',
    hoursPerTurn: int(r.hoursPerTurn, 1, 48, DEFAULT_WAIVERS.hoursPerTurn),
    dayStartHour: start < end ? start : DEFAULT_WAIVERS.dayStartHour,
    dayEndHour: start < end ? end : DEFAULT_WAIVERS.dayEndHour,
    timeZone: isZone(r.timeZone) ? r.timeZone : DEFAULT_WAIVERS.timeZone,
    openDay: int(r.openDay, 0, 6, DEFAULT_WAIVERS.openDay),
    openHour: int(r.openHour, 0, 23, DEFAULT_WAIVERS.openHour),
    rounds: int(r.rounds, 1, 5, DEFAULT_WAIVERS.rounds),
  };
}

// ------------------------------------------------------------------ time zones

interface LocalParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    formatters.set(tz, f);
  }
  return f;
}

/** Wall-clock date and time at `ms` in `tz`. */
export function localParts(ms: number, tz: string): LocalParts {
  const parts: Record<string, string> = {};
  for (const p of formatter(tz).formatToParts(new Date(ms))) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday ?? 'Sun'),
  };
}

/** UTC offset of `tz` at `ms`, in ms (e.g. −5 h for New York in winter). */
function offset(ms: number, tz: string): number {
  const p = localParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60_000) * 60_000;
}

/** The instant when the wall clock in `tz` reads year-month-day hour:00 (hour may be 24). */
export function zonedTime(year: number, month: number, day: number, hour: number, tz: string): number {
  const guess = Date.UTC(year, month - 1, day, hour);
  let at = guess - offset(guess, tz);
  at = guess - offset(at, tz); // second pass settles daylight-saving changes
  return at;
}

/** The local calendar date `days` after `p`'s date. */
function shiftDate(p: LocalParts, days: number): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function dayWindow(ms: number, s: ClockWindow, days = 0): [number, number] {
  const d = shiftDate(localParts(ms, s.timeZone), days);
  return [zonedTime(d.year, d.month, d.day, s.dayStartHour, s.timeZone), zonedTime(d.year, d.month, d.day, s.dayEndHour, s.timeZone)];
}

/** True while the waiver clock runs (inside the daily hours). */
export function clockRunning(ms: number, s: ClockWindow): boolean {
  const [start, end] = dayWindow(ms, s);
  return ms >= start && ms < end;
}

/** `ms` if the clock is running then, otherwise when it next starts. */
export function nextRunning(ms: number, s: ClockWindow): number {
  for (let days = 0; days < 3; days++) {
    const [start, end] = dayWindow(ms, s, days);
    if (ms < end) return Math.max(ms, start);
  }
  return ms;
}

/** When a turn that starts at `start` runs out: `durMs` of clock time, skipping the night. */
export function addClockTime(start: number, durMs: number, s: ClockWindow): number {
  let t = start;
  let left = durMs;
  for (let i = 0; i < 400; i++) {
    t = nextRunning(t, s);
    const [, end] = dayWindow(t, s);
    if (left <= end - t) return t + left;
    left -= end - t;
    t = end;
  }
  return t;
}

/**
 * Every turn's time slot, set when waivers open. Turns run back to back inside the daily hours;
 * a turn that wouldn't finish before the clock stops starts the next morning instead (with
 * 4-hour turns from 8 AM to 10 PM: 8–12, 12–4, 4–8, then the next team at 8 AM tomorrow).
 * Turns longer than a whole day's hours keep counting across nights.
 */
export function turnSlots(openedAt: number, count: number, s: WaiverSettings): { start: number; end: number }[] {
  const dur = s.hoursPerTurn * 3_600_000;
  const spansNights = s.hoursPerTurn > s.dayEndHour - s.dayStartHour;
  const slots: { start: number; end: number }[] = [];
  let t = openedAt;
  for (let i = 0; i < count; i++) {
    let start = nextRunning(t, s);
    let end: number;
    if (spansNights) {
      end = addClockTime(start, dur, s);
    } else {
      const [, dayEnd] = dayWindow(start, s);
      if (start + dur > dayEnd) start = nextRunning(dayEnd, s);
      end = start + dur;
    }
    slots.push({ start, end });
    t = end;
  }
  return slots;
}

/** Clock time (daytime only) between two instants. */
export function clockTimeBetween(from: number, to: number, s: ClockWindow): number {
  let total = 0;
  let t = from;
  for (let i = 0; i < 400 && t < to; i++) {
    t = nextRunning(t, s);
    if (t >= to) break;
    const [, end] = dayWindow(t, s);
    total += Math.min(end, to) - t;
    t = end;
  }
  return total;
}

/** The instant `durMs` of clock time before `end`, skipping the night (the inverse of addClockTime). */
export function subtractClockTime(end: number, durMs: number, s: ClockWindow): number {
  let t = end;
  let left = durMs;
  for (let i = 0; i < 400; i++) {
    // Step back to the end of the latest stretch of clock time at or before t.
    for (let days = 0; days < 3; days++) {
      const [start, stop] = dayWindow(t, s, -days);
      if (t > start) {
        t = Math.min(t, stop);
        break;
      }
    }
    const [start] = dayWindow(t - 1, s);
    if (left <= t - start) return t - left;
    left -= t - start;
    t = start;
  }
  return t;
}

/** The first `openDay` at `openHour` (local) at or after `after`. */
export function nextOpenTime(after: number, s: WaiverSettings): number {
  const p = localParts(after, s.timeZone);
  for (let days = 0; days < 8; days++) {
    const d = shiftDate(p, days);
    const weekday = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
    if (weekday !== s.openDay) continue;
    const at = zonedTime(d.year, d.month, d.day, s.openHour, s.timeZone);
    if (at >= after) return at;
  }
  return after;
}

/** "Tue 8:00 AM ET"-style label for messages. */
export function fmtWaiverTime(ms: number, s: WaiverSettings): string {
  const text = new Date(ms).toLocaleString('en-US', { timeZone: s.timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const zone = WAIVER_TIME_ZONES.find((z) => z.id === s.timeZone)?.abbr;
  return zone ? `${text} ${zone}` : text;
}

/** "Tue, Dec 29 · 8:00 AM ET" for schedules further out. */
export function fmtWaiverDate(ms: number, s: WaiverSettings): string {
  const d = new Date(ms);
  const day = d.toLocaleDateString('en-US', { timeZone: s.timeZone, weekday: 'short', month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { timeZone: s.timeZone, hour: 'numeric', minute: '2-digit' });
  const zone = WAIVER_TIME_ZONES.find((z) => z.id === s.timeZone)?.abbr;
  return `${day} · ${time}${zone ? ` ${zone}` : ''}`;
}

/** "Wed 8 AM–12 PM" for a turn's time slot. */
export function fmtSlot(start: number, end: number, s: WaiverSettings): string {
  const time = (ms: number) => {
    const p = localParts(ms, s.timeZone);
    const h = p.hour % 12 || 12;
    return `${h}${p.minute ? `:${String(p.minute).padStart(2, '0')}` : ''} ${p.hour < 12 ? 'AM' : 'PM'}`;
  };
  const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { timeZone: s.timeZone, weekday: 'short' });
  return day(start) === day(end) ? `${day(start)} ${time(start)}–${time(end)}` : `${day(start)} ${time(start)}–${day(end)} ${time(end)}`;
}

/** "8 AM", "10 PM", "Midnight". */
export function fmtHour(h: number): string {
  if (h === 0 || h === 24) return 'Midnight';
  if (h === 12) return 'Noon';
  return `${h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}
