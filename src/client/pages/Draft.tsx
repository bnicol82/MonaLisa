import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Dices, Moon, Pause, Play, Printer, RotateCcw, Settings2, Share2, Undo2 } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Loading, Segmented, TeamAvatar } from '../components/ui';
import { PlayerSearch, type SearchPlayer } from '../components/PlayerSearch';
import { PlayerSheet } from '../components/PlayerSheet';
import { Headshot, PlayerRow } from '../components/PlayerRow';
import { useToast } from '../components/Toast';
import { Sheet } from '../components/Sheet';
import { ClockRing, clockTone, fmtClock, useCountdown } from '../components/PickClock';
import { DraftClockSettings, DraftTimeSetting, fmtWindow } from '../components/DraftSchedule';
import type { DraftState, PlayerInfo, TeamSummary } from '../../shared/types';
import { pickClockLabel, snakeOrder, type DraftWindow } from '../../shared/draft';
import { fmtDateTime } from '../format';
import { buzz, celebrate } from '../fun';
import { sounds } from '../sound';
import { SoundButton } from '../components/ModeToggle';
import { PickCallout, type AnnouncedPick } from '../components/PickAnnouncer';
import { pickAnnouncement } from '../../shared/announce';
import { QueueList, QueueStar, useDraftQueue } from '../components/DraftQueue';
import { DraftReportCard } from '../components/DraftReportCard';
import { Link, useSearchParams } from 'react-router-dom';
import { DraftIcon, MockDraftCta } from '../components/DraftArt';

type View = 'players' | 'queue' | 'board' | 'rosters' | 'grades';

export function DraftPage() {
  const { league, reload: reloadLeague } = useLeague();
  const draft = useApi<DraftState>(`/leagues/${league.id}/draft?here=1`, league.draftStatus === 'complete' ? undefined : 3000);
  const action = useAction();
  const toast = useToast();
  const [order, setOrder] = useState<number[] | null>(null);
  const [params] = useSearchParams();
  const asked = params.get('view');
  const [view, setView] = useState<View>(asked === 'grades' || asked === 'board' || asked === 'rosters' ? asked : 'players');
  const [rosterTeam, setRosterTeam] = useState<number | null>(league.myTeamId);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** The pick that just landed while the draft room was open (it gets a little fanfare). */
  const [freshPick, setFreshPick] = useState<number | null>(null);
  const d = draft.data;
  const prev = useRef<{ status?: string; onClockPick?: number | null; picks?: number; paused?: boolean }>({});

  // Keep the league header in step, and call out the big moments.
  useEffect(() => {
    if (!d) return;
    if (d.status !== league.draftStatus) void reloadLeague();
    const was = prev.current;
    const onClockPick = d.onClock?.pickNo ?? null;
    if (was.status !== undefined) {
      const fresh = was.picks != null && d.picks.length > was.picks ? d.picks.slice(was.picks) : [];
      // Show the new pick like draft night (just the latest if several landed at once).
      const latest = fresh[fresh.length - 1];
      if (latest) {
        setFreshPick(latest.pickNo);
      }
      for (const p of fresh) {
        if (p.auto && p.teamId === league.myTeamId) {
          toast(`Time ran out, so you drafted ${d.players[p.playerId]?.name ?? 'the best player left'}`, '🤖');
        }
      }
      // Sounds: one per update, the biggest moment wins.
      let delayOnClock = false;
      if (was.status !== 'complete' && d.status === 'complete') {
        sounds.finale();
      } else if (was.status === 'pre' && d.status === 'drafting') {
        sounds.fanfare();
        delayOnClock = true;
      } else if (fresh.length > 0) {
        if (fresh.some((p) => p.teamId === league.myTeamId)) sounds.myPick();
        else sounds.pick();
        delayOnClock = true;
      } else if (was.picks != null && d.picks.length < was.picks && d.status === 'drafting') {
        sounds.drop();
      }
      if (was.status !== 'complete' && d.status === 'complete') {
        celebrate('big');
        toast('The draft is complete! Set your lineup.', '🏁');
      } else if (was.status !== 'pre' && d.status === 'pre') {
        if (!league.isCommissioner) toast('The commissioner reset the draft', '🧽');
      } else if (d.onClock?.teamId === league.myTeamId && was.onClockPick !== onClockPick && !d.paused) {
        buzz([60, 40, 60]);
        // Let the pick sound finish first.
        window.setTimeout(() => sounds.onClock(), delayOnClock ? 900 : 0);
        toast('You’re on the clock!', '⏱️');
      }
      if (d.status === 'drafting' && was.paused !== undefined && was.paused !== d.paused) {
        if (d.paused) sounds.pause();
        else sounds.confirm();
        if (!league.isCommissioner) {
          toast(d.paused ? 'The commissioner paused the draft' : 'The draft is back on', d.paused ? '⏸️' : '▶️');
        }
      }
    }
    prev.current = { status: d.status, onClockPick, picks: d.picks.length, paused: d.paused };
  }, [d, league.draftStatus, league.myTeamId, league.isCommissioner, league.teams, league.season, league.name, reloadLeague, toast]);

  // The pick clock: refresh when it runs out (the server makes the pick), buzz at 10 seconds.
  const left = useCountdown(d?.status === 'drafting' ? d.clockLeftMs : null, (d?.paused ?? false) || !(d?.clockRunning ?? true));
  const clockPick = d?.onClock?.pickNo ?? null;
  const expiredFor = useRef<number | null>(null);
  const warnedFor = useRef<number | null>(null);
  const tickedAt = useRef<string | null>(null);
  const reloadDraft = draft.reload;
  const queue = useDraftQueue(league.id, league.myTeamId != null && league.draftStatus !== 'complete', d?.picks.length);
  useEffect(() => {
    if (left == null || clockPick == null || d?.paused || !d?.clockRunning) return;
    if (left === 0 && expiredFor.current !== clockPick) {
      expiredFor.current = clockPick;
      sounds.buzzer();
      buzz([200]);
      window.setTimeout(() => void reloadDraft(), 500);
    }
    // The last ten seconds tick out loud for everyone in the draft room.
    const secs = Math.ceil(left / 1000);
    if (secs >= 1 && secs <= 10) {
      const key = `${clockPick}:${secs}`;
      if (tickedAt.current !== key) {
        tickedAt.current = key;
        sounds.tick(secs <= 3);
      }
    }
    const mineNow = d?.onClock?.teamId === league.myTeamId;
    if (mineNow && left > 0 && left <= 10_000 && (d?.pickSeconds ?? 0) >= 30 && warnedFor.current !== clockPick) {
      warnedFor.current = clockPick;
      buzz([40, 60, 40, 60, 40]);
      toast('10 seconds left to pick!', '⏰');
    }
  }, [left, clockPick, d, league.myTeamId, reloadDraft, toast]);

  if (draft.error) return <ErrorNote error={draft.error} />;
  if (!d) return <Loading />;
  const teamById = new Map(league.teams.map((t) => [t.id, t]));
  const teamName = (id: number) => teamById.get(id)?.name ?? `Team ${id}`;
  const here = new Set(d.present);
  const myTurn = d.onClock != null && (d.onClock.teamId === league.myTeamId || league.isCommissioner);

  const run = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      await Promise.all([draft.reload(), reloadLeague()]);
    });
  const setClock = (pickSeconds: number | null) =>
    void run(async () => {
      await api(`/leagues/${league.id}/draft/clock`, { body: { pickSeconds } });
      toast(pickSeconds == null ? 'Pick clock off' : `${pickClockLabel(pickSeconds)} per pick`, '⏱️');
    });
  const setWindow = (window: DraftWindow | null) =>
    void run(async () => {
      await api(`/leagues/${league.id}/draft/window`, { body: { window } });
      toast(window ? `Clock runs ${fmtWindow(window)}` : 'Clock runs day and night', '🌙');
    });
  const schedule = (at: string | null) =>
    void run(async () => {
      await api(`/leagues/${league.id}/draft/schedule`, { body: { at } });
      toast(at ? `Draft set for ${fmtDateTime(at)}` : 'Draft time cleared', '🗓️');
    });
  const clockSettings = (
    <DraftClockSettings d={d} canEdit={league.isCommissioner} busy={action.busy} onClock={setClock} onWindow={setWindow} />
  );
  const resetDraft = () => {
    if (!window.confirm('Reset the draft? Every pick and roster is cleared and the league goes back to the draft lobby. This can’t be undone.')) return;
    void run(async () => {
      await api(`/leagues/${league.id}/draft/reset`, { body: {} });
      setSettingsOpen(false);
      toast('Draft reset. Back to the lobby.', '🧽');
    });
  };

  // ------------------------------------------------------------ pre-draft
  if (d.status === 'pre') {
    const current = order ?? d.order;
    const open = league.maxTeams - league.teams.length;
    const move = (i: number, delta: number) => {
      const next = [...current];
      const j = i + delta;
      if (j < 0 || j >= next.length) return;
      [next[i], next[j]] = [next[j], next[i]];
      setOrder(next);
    };
    return (
      <div className="stack">
        <Card className="glow">
          <div className="row">
            <DraftIcon size={52} />
            <div className="grow">
              <h2>Draft room</h2>
              <p className="small muted">
                Snake draft · {d.rounds} rounds · {league.teams.length} of {league.maxTeams} managers
              </p>
              {league.myTeamId != null && <p className="small" style={{ margin: '4px 0 0' }}>You’re in. Scout players at the bottom and star ☆ them to build your queue before the draft starts.</p>}
            </div>
          </div>
          <DraftTimeSetting d={d} canEdit={league.isCommissioner} busy={action.busy} onSave={schedule} />
          {clockSettings}
          {open > 0 && league.inviteCode && (
            <button
              className="btn btn-block"
              onClick={() => {
                const url = `${window.location.origin}/join/${league.inviteCode}`;
                if (navigator.share) void navigator.share({ title: league.name, url }).catch(() => {});
                else void navigator.clipboard?.writeText(url).then(() => toast('Invite link copied', '📋'));
              }}
            >
              <Share2 size={16} /> Invite {open} more · {league.inviteCode}
            </button>
          )}
        </Card>

        {league.myTeamId != null && (
          <Card
            className="flush"
            title={`⭐ Your draft queue${queue.ids.length ? ` · ${queue.ids.length}` : ''}`}
          >
            <p className="small muted" style={{ padding: '0 16px', margin: '0 0 8px' }}>
              Your watch list, in order. If your pick clock runs out, you get the top player still on it. Reorder it with the arrows.
            </p>
            <QueueList queue={queue} onPlayer={setSheetPlayer} />
            <ErrorNote error={queue.error} />
          </Card>
        )}
        <RoomCount present={d.present} total={current.length} />
        <MockDraftCta leagueId={league.id} />
        <Card className="flush" title="Draft order">
          <ol className="order-list" style={{ padding: '0 16px' }}>
            {current.map((id, i) => {
              const team = teamById.get(id);
              return (
                <li key={id} className="list-row">
                  <span className="rank">{i + 1}</span>
                  {team && (
                    <InRoom here={here.has(id)}>
                      <TeamAvatar team={team} size={36} />
                    </InRoom>
                  )}
                  <span className="grow">
                    <strong className="block ellipsis">{teamName(id)}</strong>
                    <span className="small muted">
                      {team?.managerName}
                      {here.has(id) && <span className="in-room-text"> · in the room</span>}
                    </span>
                  </span>
                  {league.isCommissioner && (
                    <span className="row">
                      <button className="icon-btn sm" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                        <ArrowUp size={16} />
                      </button>
                      <button className="icon-btn sm" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === current.length - 1}>
                        <ArrowDown size={16} />
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="stack-sm" style={{ padding: 16 }}>
            {league.isCommissioner ? (
              <>
                <div className="row wrap">
                  <button
                    className="btn btn-ghost"
                    disabled={action.busy}
                    onClick={() =>
                      void run(async () => {
                        await api(`/leagues/${league.id}/draft/order`, { body: { randomize: true } });
                        setOrder(null);
                        toast('Order shuffled', '🎲');
                      })
                    }
                  >
                    <Dices size={16} /> Randomize
                  </button>
                  {league.previousLeagueId &&
                    (
                      [
                        ['loserFirst', '📉 Last place first', 'Last season’s last place picks first'],
                        ['winnerFirst', '🏆 Champion first', 'Last season’s champion picks first'],
                      ] as const
                    ).map(([kind, label, done]) => (
                      <button
                        key={kind}
                        className="btn btn-ghost"
                        disabled={action.busy}
                        title={`Order by last season’s final standings: ${done.toLowerCase()}`}
                        onClick={() =>
                          void run(async () => {
                            await api(`/leagues/${league.id}/draft/order`, { body: { lastSeason: kind } });
                            setOrder(null);
                            toast(done, kind === 'winnerFirst' ? '🏆' : '📉');
                          })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  {order && (
                    <button
                      className="btn btn-ghost"
                      disabled={action.busy}
                      onClick={() =>
                        void run(async () => {
                          await api(`/leagues/${league.id}/draft/order`, { body: { order } });
                          setOrder(null);
                          toast('Draft order saved', '✅');
                        })
                      }
                    >
                      Save order
                    </button>
                  )}
                </div>
                <button
                  className="btn btn-gold btn-lg btn-block"
                  disabled={action.busy || league.teams.length < 2}
                  onClick={() => {
                    if (!window.confirm(`Start the draft with ${league.teams.length} teams? Teams can’t be added afterwards.`)) return;
                    void run(async () => {
                      if (order) await api(`/leagues/${league.id}/draft/order`, { body: { order } });
                      setOrder(null);
                      await api(`/leagues/${league.id}/draft/start`, { body: {} });
                      celebrate('small');
                    });
                  }}
                >
                  <Play size={18} /> {d.scheduledAt ? 'Start draft now' : 'Start draft'}
                </button>
              </>
            ) : (
              <p className="muted small">
                {d.scheduledAt ? 'The draft starts by itself at the draft time.' : 'The commissioner starts the draft once everyone has joined.'} This page
                updates by itself.
              </p>
            )}
            <ErrorNote error={action.error} />
            {league.benchAuto && league.teams.length !== league.maxTeams && (
              <p className="muted small">Bench size follows the number of teams when the draft starts ({league.teams.length} teams right now).</p>
            )}
          </div>
        </Card>
        {league.myTeamId != null && (
          <Card title="Scout players" actions={<span className="muted small">Tap ☆ to queue</span>}>
            <PlayerSearch
              leagueId={league.id}
              availableOnly
              queueIds={queue.ids}
              onPlayer={(p) => setSheetPlayer(p)}
              action={(p: SearchPlayer) => <QueueStar queue={queue} player={p} />}
            />
          </Card>
        )}
        <PlayerSheet league={league} player={sheetPlayer} onClose={() => setSheetPlayer(null)} />
      </div>
    );
  }

  // ------------------------------------------------------ live / complete
  const slots = snakeOrder(d.order, d.rounds);
  const pickByNo = new Map(d.picks.map((p) => [p.pickNo, p]));
  const teams = d.order.length;
  const pickLabel = (pickNo: number) => {
    const round = Math.ceil(pickNo / teams);
    const inRound = pickNo - (round - 1) * teams;
    return `${round}.${String(inRound).padStart(2, '0')}`;
  };
  const upNext = d.onClock ? slots.filter((s) => s.pickNo > d.onClock!.pickNo).slice(0, 4) : [];
  const recent = [...d.picks].sort((a, b) => b.pickNo - a.pickNo).slice(0, 8);
  const mine = d.onClock?.teamId === league.myTeamId;
  const rosterOf = (teamId: number) => d.picks.filter((p) => p.teamId === teamId);
  const shownTeam = rosterTeam ?? d.order[0];
  const onClockTeam = d.onClock ? teamById.get(d.onClock.teamId) : undefined;
  const totalMs = (d.pickSeconds ?? 0) * 1000;
  const timed = left != null && totalMs > 0 && d.status === 'drafting';
  const tone = timed ? clockTone(left!, totalMs) : 'calm';
  const draftButton = (p: PlayerInfo) =>
    myTurn ? (
      <button
        className="btn btn-small btn-gold"
        disabled={action.busy || d.paused}
        onClick={() =>
          void run(async () => {
            await api(`/leagues/${league.id}/draft/pick`, { body: { playerId: p.id, pickNo: d.onClock?.pickNo } });
            celebrate('small');
            buzz(30);
            toast(`${p.name} is yours`, '🖌️');
          })
        }
      >
        Draft
      </button>
    ) : null;
  const lastPick = d.picks.reduce<DraftState['picks'][number] | null>((best, p) => (!best || p.pickNo > best.pickNo ? p : best), null);

  return (
    <div className="stack">
      {d.status === 'complete' && lastPick && (
        <section className="clock">
          <PickCallout key={lastPick.pickNo} item={announcedPick(d, lastPick, league)} fresh={freshPick === lastPick.pickNo} />
        </section>
      )}
      {d.status === 'drafting' && d.onClock && (
        <section className={`clock ${mine && !d.paused ? 'mine' : ''} ${d.paused ? 'paused' : ''}`}>
          {lastPick && <PickCallout key={lastPick.pickNo} item={announcedPick(d, lastPick, league)} fresh={freshPick === lastPick.pickNo} />}
          <div className="clock-main">
            {timed ? (
              <ClockRing fraction={left! / totalMs} tone={d.paused ? 'calm' : tone}>
                {onClockTeam && (
                  <InRoom here={here.has(onClockTeam.id)} big>
                    <TeamAvatar team={onClockTeam} size={62} />
                  </InRoom>
                )}
              </ClockRing>
            ) : (
              <span className="clock-avatar">
                {onClockTeam && (
                  <InRoom here={here.has(onClockTeam.id)} big>
                    <TeamAvatar team={onClockTeam} size={62} />
                  </InRoom>
                )}
              </span>
            )}
            <div className="grow stack-sm" style={{ gap: 4, minWidth: 0 }}>
              <span className="clock-label">{d.paused ? 'Draft paused' : mine ? 'You’re on the clock 🎯' : 'On the clock'}</span>
              <span className="clock-team ellipsis">{teamName(d.onClock.teamId)}</span>
              {!mine && !here.has(d.onClock.teamId) && <span className="small faint">Not in the draft room right now</span>}
              <span className="small muted">
                Round {d.onClock.round} · pick {pickLabel(d.onClock.pickNo)} · {d.picks.length}/{slots.length} made
              </span>
              {upNext.length > 0 && (
                <div className="up-next">
                  <span className="tiny faint">NEXT</span>
                  {upNext.map((s) => (
                    <span key={s.pickNo} className="pill">
                      {teamName(s.teamId)}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {timed && (
              <div className={`clock-time tone-${tone} ${d.paused || !d.clockRunning ? 'frozen' : ''} ${left! >= 3_600_000 ? 'long' : ''}`} role="timer" aria-label={`${fmtClock(left!)} left to pick`}>
                <span className="digits">{fmtClock(left!)}</span>
                <span className="caption">
                  {d.paused ? 'paused' : !d.clockRunning ? 'paused overnight' : left === 0 ? 'auto-picking…' : 'to pick'}
                </span>
              </div>
            )}
          </div>
          {timed && !d.paused && d.pickSeconds != null && d.pickSeconds >= 3600 && (
            <p className="small muted clock-note">
              {!d.clockRunning && d.clockResumesAt && (
                <>
                  <Moon size={13} /> Clock resumes {fmtDateTime(d.clockResumesAt)}.{' '}
                </>
              )}
              {d.pickDueAt && <>Pick due by {fmtDateTime(d.pickDueAt)}.</>}
            </p>
          )}
          {league.isCommissioner && (
            <div className="clock-tools">
              <button
                className="btn btn-small"
                disabled={action.busy}
                onClick={() => void run(() => api(`/leagues/${league.id}/draft/pause`, { body: { paused: !d.paused } }))}
              >
                {d.paused ? <Play size={15} /> : <Pause size={15} />} {d.paused ? 'Resume' : 'Pause'}
              </button>
              <button
                className="btn btn-small btn-ghost"
                disabled={action.busy || d.picks.length === 0}
                onClick={() => {
                  if (window.confirm('Undo the last pick?')) void run(() => api(`/leagues/${league.id}/draft/undo`, { body: {} }));
                }}
              >
                <Undo2 size={15} /> Undo
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => setSettingsOpen(true)}>
                <Settings2 size={15} /> Settings
              </button>
            </div>
          )}
          {!league.isCommissioner && d.pickSeconds == null && d.paused && (
            <p className="small muted">The commissioner paused the draft. Picks open again when it resumes.</p>
          )}
        </section>
      )}
      {d.status === 'complete' && (
        <Card className="glow">
          <div className="row">
            <span style={{ fontSize: 36 }} aria-hidden="true">
              🏁
            </span>
            <div className="grow">
              <h2>Draft complete</h2>
              <p className="small muted">Rosters are set. Head to My team to set your lineup.</p>
            </div>
          </div>
          {league.isCommissioner && (
            <button className="btn btn-small btn-ghost danger" disabled={action.busy} onClick={resetDraft} style={{ marginTop: 12 }}>
              <RotateCcw size={15} /> Reset draft
            </button>
          )}
        </Card>
      )}
      <ErrorNote error={action.error} />

      {d.status === 'drafting' && (
        <RoomStrip order={d.order} present={here} teamById={teamById} teamName={teamName} myTeamId={league.myTeamId} />
      )}

      {recent.length > 0 && (
        <div className="ticker" aria-label="Recent picks">
          {recent.map((p) => {
            const player = d.players[p.playerId];
            return (
              <span key={p.pickNo} className="ticker-pick">
                {player && <Headshot player={player} size={28} />}
                <span className="no">{pickLabel(p.pickNo)}</span>
                <strong>{player?.name ?? p.playerId}</strong>
                {p.auto && <span className="tag tag-auto">AUTO</span>}
                <span className="muted small">{teamName(p.teamId)}</span>
              </span>
            );
          })}
        </div>
      )}

      <div className="row between">
        <Segmented<View>
          label="Draft view"
          value={d.status === 'complete' && (view === 'players' || view === 'queue') ? 'grades' : view}
          onChange={setView}
          options={[
            ...(d.status === 'drafting' ? [{ value: 'players' as View, label: 'Players' }] : []),
            ...(d.status === 'complete' ? [{ value: 'grades' as View, label: 'Grades' }] : []),
            { value: 'board', label: 'Board' },
            { value: 'rosters', label: 'Rosters' },
            ...(d.status === 'drafting' && league.myTeamId != null
              ? [{ value: 'queue' as View, label: queue.ids.length ? `Queue ${queue.ids.length}` : 'Queue' }]
              : []),
          ]}
        />
        <SoundButton />
      </div>

      {d.status === 'drafting' && view === 'players' && (
        <Card>
          <PlayerSearch
            leagueId={league.id}
            availableOnly
            queueIds={league.myTeamId != null ? queue.ids : undefined}
            refreshKey={d.picks.length}
            onPlayer={(p) => setSheetPlayer(p)}
            action={(p: SearchPlayer) => (
              <span className="row queue-tools">
                {league.myTeamId != null && <QueueStar queue={queue} player={p} />}
                {draftButton(p)}
              </span>
            )}
          />
        </Card>
      )}

      {d.status === 'drafting' && view === 'queue' && (
        <Card className="flush" title="Your queue" actions={<span className="muted small">Autopick takes the top one</span>}>
          <QueueList queue={queue} onPlayer={setSheetPlayer} draftButton={draftButton} />
          <ErrorNote error={queue.error} />
        </Card>
      )}

      {d.status === 'complete' && (view === 'grades' || view === 'players' || view === 'queue') && (
        <DraftReportCard leagueId={league.id} teamById={teamById} myTeamId={league.myTeamId} onPlayer={setSheetPlayer} />
      )}

      {view === 'board' && (
        <Card
          title="Draft board"
          actions={
            <Link className="btn btn-ghost btn-small" to={`/l/${league.id}/boards?view=draft`}>
              <Printer size={15} /> Print or save
            </Link>
          }
        >
          <div className="board-wrap">
            <div className="board" style={{ gridTemplateColumns: `28px repeat(${teams}, 104px)` }}>
              <span />
              {d.order.map((id) => (
                <span key={id} className="board-head" title={teamName(id)}>
                  {teamName(id)}
                </span>
              ))}
              {Array.from({ length: d.rounds }, (_, r) => (
                <BoardRow key={r} round={r + 1} order={d.order} slots={slots} pickByNo={pickByNo} d={d} pickLabel={pickLabel} onPlayer={setSheetPlayer} />
              ))}
            </div>
          </div>
        </Card>
      )}

      {view === 'rosters' && (
        <Card
          className="flush"
          title="Rosters"
          actions={
            <select aria-label="Team" value={shownTeam} onChange={(e) => setRosterTeam(Number(e.target.value))} style={{ width: 'auto' }}>
              {d.order.map((id) => (
                <option key={id} value={id}>
                  {teamName(id)}
                </option>
              ))}
            </select>
          }
        >
          {rosterOf(shownTeam).length === 0 ? (
            <Empty emoji="🫥" title="No picks yet" />
          ) : (
            <div style={{ padding: '0 4px 6px' }}>
              {rosterOf(shownTeam).map((p) => {
                const player = d.players[p.playerId];
                return player ? (
                  <PlayerRow
                    key={p.pickNo}
                    player={player}
                    onClick={() => setSheetPlayer(player)}
                    leading={<span className="slot-tag">{pickLabel(p.pickNo)}</span>}
                  />
                ) : null;
              })}
            </div>
          )}
        </Card>
      )}

      <PlayerSheet league={league} player={sheetPlayer} onClose={() => setSheetPlayer(null)} />

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Draft settings">
        <div className="stack">
          {d.status === 'drafting' && (
            <div className="stack-sm">
              {clockSettings}
              <p className="small muted">Changing the time per pick gives the team on the clock a fresh clock.</p>
            </div>
          )}
          <div className="danger-zone">
            <strong>Start over</strong>
            <p className="small muted">Clears every pick and roster and goes back to the draft lobby. Teams, the draft order and the pick clock stay.</p>
            <button className="btn btn-block danger" disabled={action.busy} onClick={resetDraft}>
              <RotateCcw size={16} /> Reset draft
            </button>
          </div>
          <ErrorNote error={action.error} />
        </div>
      </Sheet>
    </div>
  );
}

function BoardRow({
  round,
  order,
  slots,
  pickByNo,
  d,
  pickLabel,
  onPlayer,
}: {
  round: number;
  order: number[];
  slots: ReturnType<typeof snakeOrder>;
  pickByNo: Map<number, DraftState['picks'][number]>;
  d: DraftState;
  pickLabel: (n: number) => string;
  onPlayer: (p: PlayerInfo) => void;
}) {
  return (
    <>
      <span className="board-round">{round}</span>
      {order.map((teamId) => {
        const slot = slots.find((s) => s.round === round && s.teamId === teamId)!;
        const pick = pickByNo.get(slot.pickNo);
        const player = pick ? d.players[pick.playerId] : null;
        const onClock = d.onClock?.pickNo === slot.pickNo;
        if (pick && player) {
          const [first, ...rest] = player.name.split(' ');
          return (
            <button
              key={teamId}
              type="button"
              className={`board-cell picked pos-bg-${player.position}`}
              onClick={() => onPlayer(player)}
              style={{ cursor: 'pointer', textAlign: 'left', font: 'inherit' }}
              title={pick.auto ? 'Auto-picked when the clock ran out' : undefined}
            >
              {pick.auto && <span className="auto-badge">AUTO</span>}
              <span className="first">{player.position === 'DEF' ? player.id : first}</span>
              <span className="last">{player.position === 'DEF' ? 'Defense' : rest.join(' ') || first}</span>
              <span className="meta">
                <span>
                  {player.position}
                  {player.team && player.position !== 'DEF' ? ` · ${player.team}` : ''}
                </span>
                <span>{pickLabel(slot.pickNo)}</span>
              </span>
            </button>
          );
        }
        return (
          <span key={teamId} className={`board-cell ${onClock ? 'on-clock' : ''}`}>
            {onClock ? 'On the clock' : <span className="faint tiny">{pickLabel(slot.pickNo)}</span>}
          </span>
        );
      })}
    </>
  );
}

/** A team avatar with a green dot when its manager has the draft room open. */
function InRoom({ here, big = false, children }: { here: boolean; big?: boolean; children: React.ReactNode }) {
  return (
    <span className={`in-room ${big ? 'big' : ''} ${here ? 'here' : ''}`}>
      {children}
      <span className="in-room-dot" role="img" aria-label={here ? 'In the draft room' : 'Not in the draft room'} />
    </span>
  );
}

/** "3 of 8 managers are in the draft room". */
function RoomCount({ present, total }: { present: number[]; total: number }) {
  const n = present.length;
  return (
    <p className="room-count small">
      <span className={`in-room-dot inline ${n ? 'here' : ''}`} aria-hidden />
      {n === 0 ? 'Nobody is in the draft room yet' : n >= total ? `Everyone is in the draft room 🎉` : `${n} of ${total} managers in the draft room`}
    </p>
  );
}

/** Who's in the room while the draft runs: every team, lit up when its manager is here. */
function RoomStrip({
  order,
  present,
  teamById,
  teamName,
  myTeamId,
}: {
  order: number[];
  present: Set<number>;
  teamById: Map<number, Parameters<typeof TeamAvatar>[0]['team'] & { id: number }>;
  teamName: (id: number) => string;
  myTeamId: number | null;
}) {
  const n = order.filter((id) => present.has(id)).length;
  return (
    <div className="room-strip" aria-label={`${n} of ${order.length} managers in the draft room`}>
      <span className="room-strip-label tiny faint">
        IN THE ROOM <strong>{n}/{order.length}</strong>
      </span>
      <div className="room-strip-teams">
        {order.map((id) => {
          const team = teamById.get(id);
          const isHere = present.has(id);
          return (
            <span key={id} className={`room-team ${isHere ? '' : 'away'}`} title={`${teamName(id)}${id === myTeamId ? ' (you)' : ''} · ${isHere ? 'in the room' : 'not here'}`}>
              {team && (
                <InRoom here={isHere}>
                  <TeamAvatar team={team} size={30} />
                </InRoom>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** A pick, worded the way it's read from the podium on draft night. */
function announcedPick(
  d: DraftState,
  p: DraftState['picks'][number],
  league: { teams: TeamSummary[]; season: number; name: string; myTeamId: number | null },
): AnnouncedPick {
  const teams = d.order.length;
  const player = d.players[p.playerId] ?? null;
  const team = league.teams.find((t) => t.id === p.teamId);
  const inRound = p.pickNo - (p.round - 1) * teams;
  return {
    pickNo: p.pickNo,
    label: `Round ${p.round} · Pick ${p.round}.${String(inRound).padStart(2, '0')}`,
    ann: pickAnnouncement({
      pickNo: p.pickNo,
      totalPicks: teams * d.rounds,
      season: league.season,
      leagueName: league.name,
      teamName: team?.name ?? `Team ${p.teamId}`,
      player,
      auto: p.auto,
    }),
    player,
    team,
    mine: p.teamId === league.myTeamId,
  };
}
