import { useEffect, useState } from 'react';
import { CalendarClock, Moon, Timer } from 'lucide-react';
import { PickClockSelect } from './PickClock';
import { DEFAULT_DRAFT_WINDOW, SLOW_DRAFT_SECONDS, pickClockLabel, type DraftWindow } from '../../shared/draft';
import { WAIVER_TIME_ZONES, fmtHour } from '../../shared/waivers';
import { fmtCountdown, fmtDateTime, toLocalInput } from '../format';
import type { DraftState } from '../../shared/types';

const zoneLabel = (tz: string) => WAIVER_TIME_ZONES.find((z) => z.id === tz)?.abbr ?? tz;

/** "8 AM–10 PM ET" */
export function fmtWindow(w: DraftWindow): string {
  return `${fmtHour(w.dayStartHour)}–${fmtHour(w.dayEndHour)} ${zoneLabel(w.timeZone)}`;
}

/** The viewer's own time zone if it's one we offer, else Eastern. */
function defaultWindow(): DraftWindow {
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return { ...DEFAULT_DRAFT_WINDOW, timeZone: WAIVER_TIME_ZONES.some((z) => z.id === mine) ? mine : DEFAULT_DRAFT_WINDOW.timeZone };
}

/** When the draft starts: the commissioner sets or clears it; everyone sees the countdown. */
export function DraftTimeSetting({
  d,
  canEdit,
  busy,
  onSave,
}: {
  d: DraftState;
  canEdit: boolean;
  busy: boolean;
  onSave: (at: string | null) => void;
}) {
  const [value, setValue] = useState(toLocalInput(d.scheduledAt));
  useEffect(() => setValue(toLocalInput(d.scheduledAt)), [d.scheduledAt]);
  const countdown = fmtCountdown(d.scheduledAt);
  const changed = value !== toLocalInput(d.scheduledAt);

  return (
    <div className="stack-sm">
      <div className="setting-row">
        <CalendarClock size={18} className="faint" />
        <strong className="grow">Draft time</strong>
        {!canEdit && <span className="muted small">{d.scheduledAt ? fmtDateTime(d.scheduledAt) : 'Not scheduled'}</span>}
      </div>
      {canEdit && (
        <div className="row wrap">
          <input
            type="datetime-local"
            aria-label="Draft date and time"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="grow"
            style={{ minWidth: 0 }}
          />
          {changed && value && (
            <button className="btn btn-small btn-gold" disabled={busy} onClick={() => onSave(new Date(value).toISOString())}>
              Save
            </button>
          )}
          {d.scheduledAt && !changed && (
            <button className="btn btn-small btn-ghost" disabled={busy} onClick={() => onSave(null)}>
              Clear
            </button>
          )}
        </div>
      )}
      <p className="small muted">
        {d.scheduledAt
          ? `Starts by itself ${countdown && countdown !== 'now' ? `in ${countdown}` : 'any moment'} (${fmtDateTime(d.scheduledAt)}, your time).`
          : canEdit
            ? 'Set a date and time and the draft starts by itself, or start it yourself below.'
            : 'The commissioner starts the draft once everyone has joined.'}
      </p>
    </div>
  );
}

/** Pick clock, plus the overnight pause for slow drafts. */
export function DraftClockSettings({
  d,
  canEdit,
  busy,
  onClock,
  onWindow,
}: {
  d: DraftState;
  canEdit: boolean;
  busy: boolean;
  onClock: (seconds: number | null) => void;
  onWindow: (w: DraftWindow | null) => void;
}) {
  const slow = d.pickSeconds != null && d.pickSeconds >= SLOW_DRAFT_SECONDS;
  const w = d.clockWindow;
  const set = (patch: Partial<DraftWindow>) => {
    const next = { ...(w ?? defaultWindow()), ...patch };
    if (next.dayEndHour > next.dayStartHour) onWindow(next);
  };

  return (
    <div className="stack-sm">
      <div className="setting-row">
        <Timer size={18} className="faint" />
        <strong className="grow">Pick clock</strong>
        {canEdit ? (
          <PickClockSelect value={d.pickSeconds} disabled={busy} onChange={onClock} />
        ) : (
          <span className="muted small">{d.pickSeconds == null ? 'No pick clock' : `${pickClockLabel(d.pickSeconds)} per pick`}</span>
        )}
      </div>
      {slow && (
        <>
          <p className="small muted">
            Slow draft: each team has {pickClockLabel(d.pickSeconds)} to pick, so nobody has to be online at the same time.
          </p>
          {canEdit ? (
            <button
              type="button"
              className="setting-row toggle-row"
              role="switch"
              aria-checked={w != null}
              disabled={busy}
              onClick={() => onWindow(w ? null : defaultWindow())}
            >
              <Moon size={18} className="faint" />
              <span className="grow">
                <strong className="block">Pause overnight</strong>
                <span className="small muted">{w ? `The clock only runs ${fmtWindow(w)}` : 'Off: the clock runs day and night'}</span>
              </span>
              <span className={`switch ${w ? 'on' : ''}`} aria-hidden="true" />
            </button>
          ) : (
            <div className="setting-row">
              <Moon size={18} className="faint" />
              <span className="grow small muted">{w ? `The clock only runs ${fmtWindow(w)}` : 'The clock runs day and night'}</span>
            </div>
          )}
          {canEdit && w && (
            <div className="row wrap" style={{ gap: 8 }}>
              <select aria-label="Clock starts" value={w.dayStartHour} disabled={busy} onChange={(e) => set({ dayStartHour: Number(e.target.value) })} style={{ width: 'auto' }}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h} disabled={h >= w.dayEndHour}>
                    {fmtHour(h)}
                  </option>
                ))}
              </select>
              <span className="muted small">to</span>
              <select aria-label="Clock stops" value={w.dayEndHour} disabled={busy} onChange={(e) => set({ dayEndHour: Number(e.target.value) })} style={{ width: 'auto' }}>
                {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                  <option key={h} value={h} disabled={h <= w.dayStartHour}>
                    {fmtHour(h)}
                  </option>
                ))}
              </select>
              <select aria-label="Time zone" value={w.timeZone} disabled={busy} onChange={(e) => set({ timeZone: e.target.value })} style={{ width: 'auto' }}>
                {WAIVER_TIME_ZONES.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}
      {d.pickSeconds != null && <p className="small muted">If time runs out, the best available player who fits the roster is drafted automatically.</p>}
    </div>
  );
}
