import { useEffect, useState, type ReactNode } from 'react';
import { LIVE_CLOCK_OPTIONS, SLOW_CLOCK_OPTIONS, pickClockLabel } from '../../shared/draft';

/**
 * Milliseconds left on the pick clock, ticking locally between polls. The server sends
 * the time left (not a deadline), so a phone with the wrong time still counts down right.
 * Small drifts between polls are ignored so the numbers don't jump around.
 */
export function useCountdown(leftMs: number | null, paused: boolean): number | null {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (leftMs == null) {
      setDeadline(null);
      return;
    }
    const next = Date.now() + leftMs;
    setNow(Date.now());
    setDeadline((cur) => (cur != null && Math.abs(cur - next) < 1500 ? cur : next));
  }, [leftMs]);

  useEffect(() => {
    if (deadline == null || paused) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [deadline, paused]);

  if (leftMs == null) return null;
  if (paused || deadline == null) return leftMs;
  return Math.max(0, deadline - now);
}

/** 1:05 · 0:09 · 7h 59m · 1d 23h */
export function fmtClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  if (total >= 86_400 + 3600) {
    const d = Math.floor(total / 86_400);
    return `${d}d ${Math.floor((total % 86_400) / 3600)}h`;
  }
  if (total >= 3600) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export type ClockTone = 'calm' | 'warn' | 'urgent';

export function clockTone(leftMs: number, totalMs: number): ClockTone {
  if (leftMs <= Math.min(10_000, totalMs * 0.25)) return 'urgent';
  if (leftMs <= totalMs * 0.35) return 'warn';
  return 'calm';
}

/** A ring around the on-the-clock avatar that drains as time runs out. */
export function ClockRing({ fraction, tone, children }: { fraction: number; tone: ClockTone; children: ReactNode }) {
  const f = Math.min(1, Math.max(0, fraction));
  return (
    <span className="clock-avatar timed">
      <svg className={`clock-ring tone-${tone}`} viewBox="0 0 80 80" aria-hidden="true">
        <circle className="track" cx="40" cy="40" r="36" pathLength={100} />
        <circle className="bar" cx="40" cy="40" r="36" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - f * 100} />
      </svg>
      {children}
    </span>
  );
}

export function PickClockSelect({
  value,
  onChange,
  disabled,
}: {
  value: number | null;
  onChange: (seconds: number | null) => void;
  disabled?: boolean;
}) {
  const known = [...LIVE_CLOCK_OPTIONS, ...SLOW_CLOCK_OPTIONS].includes(value);
  const option = (s: number | null) => (
    <option key={s ?? 'none'} value={s ?? ''}>
      {s == null ? 'No clock' : `${pickClockLabel(s)} per pick`}
    </option>
  );
  return (
    <select
      aria-label="Time per pick"
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      style={{ width: 'auto' }}
    >
      <optgroup label="Live draft">{LIVE_CLOCK_OPTIONS.map(option)}</optgroup>
      <optgroup label="Slow draft">{SLOW_CLOCK_OPTIONS.map(option)}</optgroup>
      {!known && option(value)}
    </select>
  );
}
