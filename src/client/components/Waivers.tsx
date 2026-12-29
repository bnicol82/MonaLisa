import { useEffect, useState } from 'react';
import { Check, ChevronDown, CircleSlash, Hourglass, Minus, Moon, SkipForward, TimerReset } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { ErrorNote, TeamAvatar } from './ui';
import { ClockRing, clockTone, fmtClock, useCountdown } from './PickClock';
import { useToast } from './Toast';
import { fmtHour, fmtSlot, fmtWaiverDate, fmtWaiverTime, type WaiverSettings } from '../../shared/waivers';
import type { LeagueDetail, WaiverState, WaiverTurnResult } from '../../shared/types';

/** "4 hours per team, between 8 AM and 10 PM ET" */
export function waiverRules(s: WaiverSettings): string {
  const zone = fmtWaiverTime(0, s).split(' ').pop();
  const day =
    s.dayStartHour === 0 && s.dayEndHour === 24
      ? 'around the clock'
      : `between ${fmtHour(s.dayStartHour)} and ${fmtHour(s.dayEndHour)} ${zone}`;
  return `${s.hoursPerTurn} hour${s.hoursPerTurn === 1 ? '' : 's'} per team, ${day}`;
}

/**
 * This week's waivers: who's on the clock, how long they have, and how everyone's turn went.
 * Teams go from the lowest season total to the highest.
 */
export function WaiverCard({
  league,
  state,
  reload,
}: {
  league: LeagueDetail;
  state: WaiverState;
  reload: () => Promise<void>;
}) {
  const action = useAction();
  const toast = useToast();
  const s = state.settings;
  const period = state.period;
  const open = period != null && period.closedAt == null;
  const onClock = open ? league.teams.find((t) => t.id === period.onClockTeamId) : undefined;
  const mine = onClock != null && onClock.id === league.myTeamId;
  const left = useCountdown(open ? period.leftMs : null, open ? !period.clockRunning : true);
  // A team that starts early (the team before passed) can have more than one turn's time.
  const totalMs = Math.max(s.hoursPerTurn * 3_600_000, open ? (period.leftMs ?? 0) : 0);
  const tone = left != null ? clockTone(left, totalMs) : 'calm';

  // When the clock runs out, ask the server who's up next.
  useEffect(() => {
    if (left !== 0) return;
    const id = window.setTimeout(() => void reload(), 1500);
    return () => window.clearTimeout(id);
  }, [left, reload]);

  const [more, setMore] = useState(false);
  const teamName = (id: number) => league.teams.find((t) => t.id === id)?.name ?? 'Team';

  const post = (path: string, done: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    void action.run(async () => {
      await api(`/leagues/${league.id}/waivers/${path}`, { body: {} });
      await reload();
      toast(done, '🧾');
    });
  };

  const orderList = (
    <>
      {period && (
        <ol className="waiver-order" aria-label="Waiver order">
          {period.order.map((teamId, i) => {
            const result = period.results[i];
            const current = open && i === period.turn;
            const team = league.teams.find((t) => t.id === teamId);
            return (
              <li
                key={i}
                className={`waiver-row ${current ? 'current' : ''} ${teamId === league.myTeamId ? 'me' : ''}`}
              >
                <span className="rank">{i + 1}</span>
                {team && <TeamAvatar team={team} size={28} />}
                <span className="grow ellipsis">{teamName(teamId)}</span>
                <TurnStatus
                  result={result}
                  current={current}
                  upNext={open && i === period.turn + 1}
                  slot={open && i > period.turn ? (period.slots?.[i] ?? null) : null}
                  state={state}
                />
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
  const rules = (
    <p className="tiny faint" style={{ margin: 0 }}>
      Lowest season points picks first · {waiverRules(s)}. Turns that don’t fit before {fmtHour(s.dayEndHour)} start the
      next morning. Time slots are set when waivers open; when a team passes or picks early, the next team can start
      sooner.
    </p>
  );

  // Locked between windows: one small row; the rules and last week's order open from it.
  if (!open) {
    const canOpen = league.isCommissioner && league.draftStatus === 'complete';
    const title = state.nextOpenAt || !period ? 'Waivers locked' : 'Waivers are done for the season';
    const sub = state.nextOpenAt
      ? `Opens ${fmtWaiverDate(Date.parse(state.nextOpenAt), s)}`
      : league.draftStatus !== 'complete'
        ? 'Start the week after the first games'
        : 'No more windows this season';
    return (
      <section className="card waiver-mini" aria-label="Waivers">
        <div className="waiver-mini-row">
          <span className="waiver-lock sm" aria-hidden="true">
            <Hourglass size={16} />
          </span>
          <div className="grow" style={{ minWidth: 0 }}>
            <strong className="block">{title}</strong>
            <span className="small muted block">{sub}</span>
          </div>
          {canOpen && (
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Open waivers now"
              title="Open waivers now"
              disabled={action.busy}
              onClick={() =>
                post('open', 'Waivers are open', 'Open waivers now? Teams go from lowest to highest season points.')
              }
            >
              <TimerReset size={16} />
            </button>
          )}
          <button
            type="button"
            className={`icon-btn sm waiver-more ${more ? 'on' : ''}`}
            aria-expanded={more}
            aria-label="How waivers work"
            onClick={() => setMore((m) => !m)}
          >
            <ChevronDown size={16} />
          </button>
        </div>
        {more && (
          <div className="waiver-mini-more">
            {orderList}
            {rules}
          </div>
        )}
        <ErrorNote error={action.error} />
      </section>
    );
  }

  return (
    <section
      className={`clock waiver-card ${mine ? 'mine' : ''} ${open && !period.clockRunning ? 'paused' : ''}`}
      aria-label="Waivers"
    >
      <div className="row between">
        <h3>{period ? `${period.label} waivers` : 'Waivers'}</h3>
        <span className={`pill ${open ? 'pill-open' : ''}`}>{open ? 'Open' : 'Locked'}</span>
      </div>

      {open && onClock ? (
        <div className="clock-main">
          <ClockRing fraction={(left ?? 0) / totalMs} tone={period.clockRunning ? tone : 'calm'}>
            <TeamAvatar team={onClock} size={56} />
          </ClockRing>
          <div className="grow stack-sm" style={{ gap: 4, minWidth: 0 }}>
            <span className="clock-label">{mine ? 'Your waiver turn 🎯' : 'On the clock'}</span>
            <span className="clock-team ellipsis">{onClock.name}</span>
            <span className="small muted">
              {period.clockRunning
                ? `Turn ends ${period.deadline ? fmtWaiverTime(Date.parse(period.deadline), s) : ''}`
                : `Paused overnight · turn ends ${period.deadline ? fmtWaiverTime(Date.parse(period.deadline), s) : ''}`}
            </span>
          </div>
          {left != null && (
            <div
              className={`clock-time tone-${tone} ${period.clockRunning ? '' : 'frozen'}`}
              role="timer"
              aria-label={`${fmtClock(left)} left on ${onClock.name}’s turn`}
            >
              <span className="digits">{fmtClock(left)}</span>
              <span className="caption">{period.clockRunning ? 'left' : 'paused'}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="row" style={{ gap: 12 }}>
          <span className="waiver-lock" aria-hidden="true">
            <Hourglass size={22} />
          </span>
          <div className="grow">
            <strong>
              {state.nextOpenAt
                ? 'Rosters are locked'
                : period
                  ? 'Waivers are done for the season'
                  : 'Rosters are locked'}
            </strong>
            <div className="small muted">
              {state.nextOpenAt
                ? `Next waivers open ${fmtWaiverDate(Date.parse(state.nextOpenAt), s)}`
                : league.draftStatus !== 'complete'
                  ? 'Waivers start the week after the first games.'
                  : 'No more waiver windows are scheduled.'}
            </div>
          </div>
        </div>
      )}

      {mine && (
        <p className="small" style={{ margin: 0 }}>
          Tap <strong>+</strong> on any available player below to claim them. One pickup per turn — or pass if you don’t
          want anyone, so the next team can go early.
        </p>
      )}

      {orderList}
      {rules}

      <ErrorNote error={action.error} />
      {(mine || league.isCommissioner) && (
        <div className="clock-tools">
          {open && mine && (
            <button
              className="btn btn-small btn-ghost"
              disabled={action.busy}
              onClick={() => post('pass', 'You passed', 'Pass your waiver turn?')}
            >
              <SkipForward size={16} /> Pass my turn
            </button>
          )}
          {open && league.isCommissioner && onClock && !mine && (
            <button
              className="btn btn-small btn-ghost"
              disabled={action.busy}
              onClick={() => post('pass', `Skipped ${onClock.name}`, `Skip ${onClock.name}’s turn?`)}
            >
              <SkipForward size={16} /> Skip {onClock.name}
            </button>
          )}
          {league.isCommissioner && league.draftStatus === 'complete' && (
            <button
              className="btn btn-small btn-ghost"
              disabled={action.busy}
              onClick={() =>
                post(
                  'open',
                  'Waivers are open',
                  open
                    ? 'Start this week’s waivers over? The order is reset from the current standings.'
                    : 'Open waivers now? Teams go from lowest to highest season points.',
                )
              }
            >
              <TimerReset size={16} /> {open ? 'Restart' : 'Open now'}
            </button>
          )}
          {open && league.isCommissioner && (
            <button
              className="btn btn-small btn-ghost danger"
              disabled={action.busy}
              onClick={() => post('close', 'Waivers closed', 'Close waivers for everyone?')}
            >
              <CircleSlash size={16} /> Close
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function TurnStatus({
  result,
  current,
  upNext,
  slot,
  state,
}: {
  result: WaiverTurnResult | undefined;
  current: boolean;
  upNext: boolean;
  slot: { start: string; end: string } | null;
  state: WaiverState;
}) {
  if (current) return <span className="turn-tag now">On the clock</span>;
  if (!result) {
    if (state.period?.closedAt) return <span className="turn-tag">Closed</span>;
    const when = slot ? ` · ${fmtSlot(Date.parse(slot.start), Date.parse(slot.end), state.settings)}` : '';
    return <span className="turn-tag ellipsis">{(upNext ? 'Up next' : 'Waiting') + when}</span>;
  }
  switch (result.outcome) {
    case 'pick': {
      const p = result.playerId ? state.players[result.playerId] : undefined;
      const drop = result.dropPlayerId;
      return (
        <span className="turn-tag pick">
          <Check size={13} aria-hidden="true" />
          <span className="ellipsis">
            <span className="sr-only">Added </span>
            {p ? p.name : 'Claimed'}
          </span>
          {drop && (
            <>
              <Minus size={13} className="turn-drop" aria-hidden="true" />
              <span className="ellipsis turn-drop">
                <span className="sr-only">Dropped </span>
                {state.players[drop]?.name ?? `Player ${drop}`}
              </span>
            </>
          )}
          {drop === null && <span className="turn-nodrop">No drop</span>}
        </span>
      );
    }
    case 'pass':
      return <span className="turn-tag">Passed</span>;
    case 'skip':
      return <span className="turn-tag">Skipped</span>;
    case 'timeout':
      return (
        <span className="turn-tag">
          <Moon size={12} /> Time ran out
        </span>
      );
  }
}
