import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Lightbulb, Pause, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Field, Loading, Segmented, TeamAvatar } from '../components/ui';
import { Headshot, PlayerRow } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { useToast } from '../components/Toast';
import { ClockRing, clockTone, fmtClock } from '../components/PickClock';
import { sounds } from '../sound';
import { buzz, celebrate } from '../fun';
import {
  STRATEGIES,
  applyMockPick,
  chooseMockPick,
  createMock,
  isOut,
  mockOnClock,
  mockOrder,
  mockOutlook,
  mockReport,
  soloValue,
  type MockChoice,
  type MockPlayer,
  type MockPool,
  type MockState,
  type MockTeam,
} from '../../shared/mock';
import { MAX_TEAMS, MIN_TEAMS, POSITIONS } from '../../shared/rules';
import type { PlayerInfo, TeamSummary } from '../../shared/types';

type Speed = 'instant' | 'quick' | 'live';
const SPEED_MS: Record<Speed, number> = { instant: 60, quick: 700, live: 2500 };
interface Settings {
  teams: number;
  slot: number | null;
  speed: Speed;
  clock: number | null;
}
interface Saved {
  settings: Settings;
  state: MockState;
}
type View = 'players' | 'board' | 'teams' | 'mine';
type Sort = 'value' | 'perGame' | 'games';

const storeKey = (leagueId: string) => `monalisa:mock:${leagueId}`;
function load(leagueId: string): Saved | null {
  try {
    const raw = localStorage.getItem(storeKey(leagueId));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}
function save(leagueId: string, saved: Saved | null) {
  try {
    if (saved) localStorage.setItem(storeKey(leagueId), JSON.stringify(saved));
    else localStorage.removeItem(storeKey(leagueId));
  } catch {
    /* private mode: the mock just won't survive a reload */
  }
}

/**
 * A practice draft against computer teams with different strategies. Everything happens on this
 * device: nothing is saved to the league and nobody else sees it.
 */
export function MockDraftPage() {
  const { league } = useLeague();
  const pool = useApi<MockPool>(`/leagues/${league.id}/mock`);
  const [saved, setSaved] = useState<Saved | null>(() => load(league.id));
  const [settings, setSettings] = useState<Settings>(
    () => saved?.settings ?? { teams: 0, slot: null, speed: 'quick', clock: null },
  );

  const update = (next: Saved | null) => {
    setSaved(next);
    save(league.id, next);
  };

  if (pool.error && !pool.data) return <ErrorNote error={pool.error} />;
  if (!pool.data) return <Loading label="Scouting the player pool…" />;
  const data = pool.data;

  // Until chosen, the league's own size.
  const shown = settings.teams ? settings : { ...settings, teams: data.teamCount };
  if (!saved) {
    return (
      <MockSetup
        pool={data}
        settings={shown}
        onChange={setSettings}
        onStart={() => update({ settings: shown, state: createMock(data, { teamCount: shown.teams, slot: shown.slot }) })}
        leagueId={league.id}
      />
    );
  }
  return (
    <MockRoom
      key={saved.state.seed}
      pool={data}
      saved={saved}
      myTeam={league.teams.find((t) => t.id === league.myTeamId) ?? null}
      onChange={update}
      onAgain={() => update({ settings: saved.settings, state: createMock(data, { teamCount: saved.settings.teams, slot: saved.settings.slot }) })}
      onQuit={() => {
        setSettings(saved.settings);
        update(null);
      }}
    />
  );
}

function MockSetup({
  pool,
  settings,
  onChange,
  onStart,
  leagueId,
}: {
  pool: MockPool;
  settings: Settings;
  onChange: (s: Settings) => void;
  onStart: () => void;
  leagueId: string;
}) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  const teams = Array.from({ length: MAX_TEAMS - MIN_TEAMS + 1 }, (_, i) => MIN_TEAMS + i);
  const bench = settings.teams === pool.teamCount ? pool.benchSlots : 2 + (MAX_TEAMS - settings.teams);
  return (
    <div className="stack">
      <Card className="glow">
        <div className="row">
          <span style={{ fontSize: 40 }} aria-hidden="true">
            🤖
          </span>
          <div className="grow">
            <h2>Mock draft</h2>
            <p className="small muted">
              Practice against computer teams that know this format: a player only scores while his team is still playing, so games left
              matter as much as points per game. Just you and the bots: nothing here touches the league.
            </p>
          </div>
        </div>
      </Card>
      <Card title="Setup">
        <div className="stack">
          <div className="grid-2">
            <Field label="Teams">
              <select value={settings.teams} onChange={(e) => set({ teams: Number(e.target.value), slot: null })}>
                {teams.map((n) => (
                  <option key={n} value={n}>
                    {n} teams
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Your pick">
              <select value={settings.slot ?? ''} onChange={(e) => set({ slot: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Random</option>
                {Array.from({ length: settings.teams }, (_, i) => (
                  <option key={i} value={i + 1}>
                    Pick {i + 1}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="field">
            <span className="field-label">Computer teams pick</span>
            <Segmented<Speed>
              label="Computer pick speed"
              fill
              value={settings.speed}
              onChange={(speed) => set({ speed })}
              options={[
                { value: 'instant', label: 'Instantly' },
                { value: 'quick', label: 'Quickly' },
                { value: 'live', label: 'Like draft night' },
              ]}
            />
          </div>
          <div className="field">
            <span className="field-label">Your clock</span>
            <Segmented<string>
              label="Your pick clock"
              fill
              value={String(settings.clock ?? 'off')}
              onChange={(v) => set({ clock: v === 'off' ? null : Number(v) })}
              options={[
                { value: 'off', label: 'No clock' },
                { value: '30', label: '30 sec' },
                { value: '60', label: '1 min' },
                { value: '90', label: '90 sec' },
              ]}
            />
            <span className="field-hint">When it runs out, you get the pick the Analyst would make.</span>
          </div>
          <p className="small muted">
            {settings.teams * (4 + bench)} picks: 4 starters and {bench} bench for each team. Projections and playoff odds are today’s, for{' '}
            {pool.weeks.length === 1 ? 'the week' : `the ${pool.weeks.length} weeks`} left.
          </p>
          <button className="btn btn-gold btn-lg btn-block" onClick={onStart}>
            <Play size={18} /> Start mock draft
          </button>
        </div>
      </Card>
      <Card title="Who you’re up against">
        <div className="stack-sm">
          {Object.values(STRATEGIES).map((s) => (
            <div key={s.key} className="row" style={{ alignItems: 'flex-start' }}>
              <span style={{ fontSize: 24, lineHeight: 1 }} aria-hidden="true">
                {s.emoji}
              </span>
              <div className="grow">
                <strong>{s.label}</strong>
                <p className="small muted">{s.blurb}</p>
              </div>
            </div>
          ))}
          <p className="small faint">
            Every computer team plays the rest of the season out dozens of times (who makes the playoffs, who wins, the #1 seeds’ bye) and
            takes the player who adds the most to its lineup, looking ahead to who’ll be gone by its next turn.
          </p>
          <Link className="small" to={`/l/${leagueId}/draft`}>
            Back to the draft room
          </Link>
        </div>
      </Card>
    </div>
  );
}

function botTeam(t: MockTeam, me: TeamSummary | null): Pick<TeamSummary, 'name' | 'avatar'> & Partial<TeamSummary> {
  if (t.strategy == null) return me ? { ...me, name: me.name } : { name: 'You', avatar: null };
  return { name: t.name, avatar: null, logo: 'emoji', emoji: STRATEGIES[t.strategy].emoji };
}

function MockRoom({
  pool,
  saved,
  myTeam,
  onChange,
  onAgain,
  onQuit,
}: {
  pool: MockPool;
  saved: Saved;
  myTeam: TeamSummary | null;
  onChange: (s: Saved) => void;
  onAgain: () => void;
  onQuit: () => void;
}) {
  const { league } = useLeague();
  const toast = useToast();
  const { state, settings } = saved;
  const [view, setView] = useState<View>('players');
  const [paused, setPaused] = useState(false);
  const [hint, setHint] = useState<MockChoice | null>(null);
  const [sheet, setSheet] = useState<PlayerInfo | null>(null);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<string>('ALL');
  const [sort, setSort] = useState<Sort>('value');
  const [left, setLeft] = useState<number | null>(null);
  const byId = useMemo(() => new Map(pool.players.map((p) => [p.id, p])), [pool]);
  const order = useMemo(() => mockOrder(state), [state.teams, state.benchSlots]); // eslint-disable-line react-hooks/exhaustive-deps
  const slot = mockOnClock(state);
  const mine = slot?.teamId === state.userTeamId;
  const teams = state.teams.length;
  const rounds = order.length / teams;
  const teamOf = (id: number) => state.teams.find((t) => t.id === id)!;
  const nameOf = (id: number) => (id === state.userTeamId ? (myTeam?.name ?? 'You') : teamOf(id).name);
  const pickLabel = (pickNo: number) => {
    const round = Math.ceil(pickNo / teams);
    return `${round}.${String(pickNo - (round - 1) * teams).padStart(2, '0')}`;
  };
  const stateRef = useRef(state);
  stateRef.current = state;

  const pick = (playerId: string, reason = '', auto = false) => {
    const next = applyMockPick(stateRef.current, playerId, reason, auto);
    if (next === stateRef.current) return;
    setHint(null);
    onChange({ settings, state: next });
  };

  // Computer teams pick by themselves.
  useEffect(() => {
    if (!slot || mine || paused) return;
    const timer = window.setTimeout(() => {
      const choice = chooseMockPick(pool, stateRef.current);
      if (!choice) return;
      if (settings.speed !== 'instant') sounds.pick();
      pick(choice.playerId, choice.reason);
    }, SPEED_MS[settings.speed]);
    return () => window.clearTimeout(timer);
  }, [state.picks.length, paused]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your turn: a nudge, and the clock if there is one.
  useEffect(() => {
    if (!mine) {
      setLeft(null);
      return;
    }
    sounds.onClock();
    buzz(20);
    if (settings.clock == null) return;
    const deadline = Date.now() + settings.clock * 1000;
    setLeft(settings.clock * 1000);
    const timer = window.setInterval(() => {
      const ms = Math.max(0, deadline - Date.now());
      setLeft(ms);
      if (ms <= 0) {
        window.clearInterval(timer);
        const choice = chooseMockPick(pool, stateRef.current, 'analyst');
        if (choice) {
          toast(`Time ran out, so you drafted ${byId.get(choice.playerId)?.name ?? 'the best player left'}`, '🤖');
          pick(choice.playerId, '', true);
        }
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [mine, state.picks.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // The end.
  const done = !slot;
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current) {
      sounds.finale();
      celebrate('big');
    }
    wasDone.current = done;
  }, [done]);

  const taken = new Set(state.picks.map((p) => p.playerId));
  const myPicks = state.picks.filter((p) => p.teamId === state.userTeamId).map((p) => byId.get(p.playerId)!).filter(Boolean);
  const available = pool.players
    .filter((p) => !taken.has(p.id))
    .filter((p) => pos === 'ALL' || p.positions.includes(pos))
    .filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()) || p.team?.toLowerCase() === q.trim().toLowerCase())
    .sort((a, b) => (sort === 'perGame' ? b.perGame - a.perGame : sort === 'games' ? b.games - a.games || soloValue(b) - soloValue(a) : soloValue(b) - soloValue(a)))
    .slice(0, 60);
  const recent = [...state.picks].reverse().slice(0, 6);
  const onClockTeam = slot ? teamOf(slot.teamId) : null;
  const upNext = slot ? order.filter((s) => s.pickNo > slot.pickNo).slice(0, 4) : [];
  const total = (settings.clock ?? 0) * 1000;

  const draftButton = (p: MockPlayer) =>
    mine ? (
      <button
        className="btn btn-small btn-gold"
        onClick={() => {
          sounds.myPick();
          buzz(30);
          pick(p.id);
          toast(`${p.name} is yours`, '🖌️');
        }}
      >
        Draft
      </button>
    ) : null;

  return (
    <div className="stack">
      {done ? (
        <MockResults pool={pool} state={state} myTeam={myTeam} nameOf={nameOf} onPlayer={setSheet} onAgain={onAgain} onQuit={onQuit} />
      ) : (
        slot &&
        onClockTeam && (
          <section className={`clock ${mine ? 'mine' : ''} ${paused && !mine ? 'paused' : ''}`}>
            <div className="clock-main">
              {mine && left != null && total > 0 ? (
                <ClockRing fraction={left / total} tone={clockTone(left, total)}>
                  <TeamAvatar team={botTeam(onClockTeam, myTeam)} size={62} />
                </ClockRing>
              ) : (
                <span className="clock-avatar">
                  <TeamAvatar team={botTeam(onClockTeam, myTeam)} size={62} />
                </span>
              )}
              <div className="grow stack-sm" style={{ gap: 4, minWidth: 0 }}>
                <span className="clock-label">{mine ? 'You’re on the clock 🎯' : paused ? 'Computer teams paused' : 'On the clock'}</span>
                <span className="clock-team ellipsis">{nameOf(slot.teamId)}</span>
                {!mine && onClockTeam.strategy && (
                  <span className="small faint">
                    {STRATEGIES[onClockTeam.strategy].emoji} {STRATEGIES[onClockTeam.strategy].label}
                    {onClockTeam.targets.length > 0 && ` · likes ${onClockTeam.targets.join(' & ')}`}
                  </span>
                )}
                <span className="small muted">
                  Round {slot.round} · pick {pickLabel(slot.pickNo)} · {state.picks.length}/{order.length} made
                </span>
                {upNext.length > 0 && (
                  <div className="up-next">
                    <span className="tiny faint">NEXT</span>
                    {upNext.map((s) => (
                      <span key={s.pickNo} className={`pill ${s.teamId === state.userTeamId ? 'pill-gold' : ''}`}>
                        {nameOf(s.teamId)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {mine && left != null && total > 0 && (
                <div className={`clock-time tone-${clockTone(left, total)}`} role="timer" aria-label={`${fmtClock(left)} left to pick`}>
                  <span className="digits">{fmtClock(left)}</span>
                  <span className="caption">to pick</span>
                </div>
              )}
            </div>
            <div className="clock-tools">
              {mine ? (
                <button className="btn btn-small" onClick={() => setHint(chooseMockPick(pool, state, 'analyst'))}>
                  <Lightbulb size={15} /> Suggest a pick
                </button>
              ) : (
                <button className="btn btn-small" onClick={() => setPaused(!paused)}>
                  {paused ? <Play size={15} /> : <Pause size={15} />} {paused ? 'Resume' : 'Pause'}
                </button>
              )}
              <button
                className="btn btn-small btn-ghost"
                onClick={() => {
                  if (window.confirm('Start this mock over with new computer teams?')) onAgain();
                }}
              >
                <RotateCcw size={15} /> Restart
              </button>
              <button
                className="btn btn-small btn-ghost"
                onClick={() => {
                  if (window.confirm('Leave this mock draft?')) onQuit();
                }}
              >
                <X size={15} /> Quit
              </button>
            </div>
            {mine && hint && byId.get(hint.playerId) && (
              <div className="mock-hint">
                <Sparkles size={16} />
                <span className="grow small">
                  The Analyst would take <strong>{byId.get(hint.playerId)!.name}</strong>: {hint.reason.toLowerCase()}.
                </span>
                <button className="btn btn-small btn-gold" onClick={() => pick(hint.playerId)}>
                  Draft him
                </button>
              </div>
            )}
          </section>
        )
      )}

      {recent.length > 0 && (
        <div className="ticker" aria-label="Recent picks">
          {recent.map((p) => {
            const player = byId.get(p.playerId);
            return (
              <span key={p.pickNo} className="ticker-pick mock-pick">
                {player && <Headshot player={player} size={28} />}
                <span className="no">{pickLabel(p.pickNo)}</span>
                <span className="stack-sm" style={{ gap: 0, minWidth: 0 }}>
                  <span>
                    <strong>{player?.name ?? p.playerId}</strong> {p.auto && <span className="tag tag-auto">AUTO</span>}{' '}
                    <span className="muted small">{nameOf(p.teamId)}</span>
                  </span>
                  {p.reason && <span className="tiny faint ellipsis">“{p.reason}”</span>}
                </span>
              </span>
            );
          })}
        </div>
      )}

      <Segmented<View>
        label="Mock draft view"
        value={done && view === 'players' ? 'board' : view}
        onChange={setView}
        fill
        options={[
          ...(done ? [] : [{ value: 'players' as View, label: 'Players' }]),
          { value: 'board', label: 'Board' },
          { value: 'teams', label: 'Bots' },
          { value: 'mine', label: `Mine ${myPicks.length}` },
        ]}
      />

      {view === 'players' && !done && (
        <Card className="flush">
          <div className="stack-sm" style={{ padding: 12 }}>
            <input type="search" placeholder="Search players or a team (KC)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" />
            <div className="chips" role="group" aria-label="Position">
              {['ALL', ...POSITIONS].map((p) => (
                <button key={p} type="button" className={`chip ${pos === p ? 'active' : ''}`} onClick={() => setPos(p)}>
                  {p === 'ALL' ? 'All' : p}
                </button>
              ))}
            </div>
            <Segmented<Sort>
              label="Sort players"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'value', label: 'Season value' },
                { value: 'perGame', label: 'Pts / game' },
                { value: 'games', label: 'Games left' },
              ]}
            />
          </div>
          {available.length === 0 ? (
            <Empty emoji="🔍" title="Nobody left who matches" />
          ) : (
            <div style={{ padding: '0 4px 6px' }}>
              {available.map((p) => (
                <PlayerRow
                  key={p.id}
                  player={p}
                  onClick={() => setSheet(p)}
                  state={isOut(p) ? 'dim' : undefined}
                  detail={`≈ ${Math.round(soloValue(p))} pts rest of season`}
                  stats={[
                    { label: 'PTS/G', value: p.perGame, kind: 'proj' },
                    { label: 'GAMES', value: p.games, kind: 'games' },
                  ]}
                  trailing={draftButton(p)}
                />
              ))}
            </div>
          )}
        </Card>
      )}

      {(view === 'board' || (done && view === 'players')) && (
        <Card title="Mock board">
          <div className="board-wrap">
            <div className="board" style={{ gridTemplateColumns: `28px repeat(${teams}, 104px)` }}>
              <span />
              {state.teams.map((t) => (
                <span key={t.id} className={`board-head ${t.id === state.userTeamId ? 'mine' : ''}`} title={nameOf(t.id)}>
                  {t.strategy ? `${STRATEGIES[t.strategy].emoji} ` : '⭐ '}
                  {nameOf(t.id)}
                </span>
              ))}
              {Array.from({ length: rounds }, (_, r) => (
                <MockBoardRow key={r} round={r + 1} state={state} order={order} byId={byId} pickLabel={pickLabel} onPlayer={setSheet} />
              ))}
            </div>
          </div>
        </Card>
      )}

      {view === 'teams' && (
        <div className="stack">
          {state.teams
            .filter((t) => t.strategy)
            .map((t) => {
              const s = STRATEGIES[t.strategy!];
              const picks = state.picks.filter((p) => p.teamId === t.id);
              return (
                <Card key={t.id}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <TeamAvatar team={botTeam(t, myTeam)} size={40} />
                    <div className="grow">
                      <strong>{t.name}</strong>
                      <div className="small muted">
                        {s.label}
                        {t.targets.length > 0 && ` · believes in ${t.targets.join(' & ')}`}
                      </div>
                      <p className="small faint">{s.blurb}</p>
                    </div>
                  </div>
                  {picks.length > 0 && (
                    <div style={{ marginTop: 6 }}>
                      {picks.map((p) => {
                        const player = byId.get(p.playerId);
                        return player ? (
                          <PlayerRow
                            key={p.pickNo}
                            player={player}
                            onClick={() => setSheet(player)}
                            leading={<span className="slot-tag">{pickLabel(p.pickNo)}</span>}
                            detail={p.reason ? `“${p.reason}”` : undefined}
                          />
                        ) : null;
                      })}
                    </div>
                  )}
                </Card>
              );
            })}
        </div>
      )}

      {view === 'mine' && (
        <Card className="flush" title="Your team">
          {myPicks.length === 0 ? (
            <Empty emoji="🫥" title="No picks yet">
              You pick {order.filter((s) => s.teamId === state.userTeamId).slice(0, 2).map((s) => pickLabel(s.pickNo)).join(' and ')} first.
            </Empty>
          ) : (
            <div style={{ padding: '0 4px 6px' }}>
              {state.picks
                .filter((p) => p.teamId === state.userTeamId)
                .map((p) => {
                  const player = byId.get(p.playerId);
                  return player ? (
                    <PlayerRow
                      key={p.pickNo}
                      player={player}
                      onClick={() => setSheet(player)}
                      leading={<span className="slot-tag">{pickLabel(p.pickNo)}</span>}
                      stats={[
                        { label: 'PTS/G', value: player.perGame, kind: 'proj' },
                        { label: 'GAMES', value: player.games, kind: 'games' },
                      ]}
                    />
                  ) : null;
                })}
            </div>
          )}
        </Card>
      )}

      <p className="tiny faint center">
        <Bot size={12} /> Mock drafts stay on this phone. Nothing here changes {league.name}.
      </p>
      <PlayerSheet league={league} player={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}

function MockBoardRow({
  round,
  state,
  order,
  byId,
  pickLabel,
  onPlayer,
}: {
  round: number;
  state: MockState;
  order: ReturnType<typeof mockOrder>;
  byId: Map<string, MockPlayer>;
  pickLabel: (n: number) => string;
  onPlayer: (p: PlayerInfo) => void;
}) {
  const onClock = mockOnClock(state)?.pickNo;
  return (
    <>
      <span className="board-round">{round}</span>
      {state.teams.map((t) => {
        const s = order.find((o) => o.round === round && o.teamId === t.id)!;
        const pick = state.picks.find((p) => p.pickNo === s.pickNo);
        const player = pick ? byId.get(pick.playerId) : null;
        if (pick && player) {
          const [first, ...rest] = player.name.split(' ');
          return (
            <button
              key={t.id}
              type="button"
              className={`board-cell picked pos-bg-${player.position}`}
              onClick={() => onPlayer(player)}
              style={{ cursor: 'pointer', textAlign: 'left', font: 'inherit' }}
              title={pick.reason || undefined}
            >
              {pick.auto && <span className="auto-badge">AUTO</span>}
              <span className="first">{player.position === 'DEF' ? player.id : first}</span>
              <span className="last">{player.position === 'DEF' ? 'Defense' : rest.join(' ') || first}</span>
              <span className="meta">
                <span>
                  {player.position}
                  {player.team && player.position !== 'DEF' ? ` · ${player.team}` : ''}
                </span>
                <span>{pickLabel(s.pickNo)}</span>
              </span>
            </button>
          );
        }
        return (
          <span key={t.id} className={`board-cell ${onClock === s.pickNo ? 'on-clock' : ''}`}>
            {onClock === s.pickNo ? 'On the clock' : <span className="faint tiny">{pickLabel(s.pickNo)}</span>}
          </span>
        );
      })}
    </>
  );
}

function MockResults({
  pool,
  state,
  myTeam,
  nameOf,
  onPlayer,
  onAgain,
  onQuit,
}: {
  pool: MockPool;
  state: MockState;
  myTeam: TeamSummary | null;
  nameOf: (id: number) => string;
  onPlayer: (p: PlayerInfo) => void;
  onAgain: () => void;
  onQuit: () => void;
}) {
  const report = useMemo(() => mockReport(pool, state), [pool, state]);
  const outlook = useMemo(() => mockOutlook(pool, state), [pool, state]);
  const byId = new Map(pool.players.map((p) => [p.id, p]));
  const ranked = [...state.teams].sort((a, b) => (outlook.get(b.id)?.mean ?? 0) - (outlook.get(a.id)?.mean ?? 0));
  const mine = report.teams.find((t) => t.teamId === state.userTeamId)!;
  const myPlace = ranked.findIndex((t) => t.id === state.userTeamId) + 1;
  const me = outlook.get(state.userTeamId)!;
  const steal = mine.steal ? byId.get(mine.steal.playerId) : null;
  const reach = mine.reach ? byId.get(mine.reach.playerId) : null;
  return (
    <>
      <Card className="glow">
        <div className="row">
          <span className={`report-grade g-${mine.grade[0]}`} style={{ width: 64, height: 64, fontSize: 30 }} aria-label={`Grade ${mine.grade}`}>
            {mine.grade}
          </span>
          <div className="grow">
            <h2>Mock complete</h2>
            <p className="small muted">
              You finished <strong>{ordinalWord(myPlace)}</strong> of {state.teams.length} on projected points: about {Math.round(me.mean)} (most
              likely between {Math.round(me.low)} and {Math.round(me.high)}, depending on how the playoffs go).
            </p>
          </div>
        </div>
        {(steal || reach) && (
          <div className="stack-sm" style={{ marginTop: 10 }}>
            {steal && (
              <button type="button" className="btn-link small" onClick={() => onPlayer(steal)}>
                💎 Steal: {steal.name} at {mine.steal!.pickNo}, about {mine.steal!.diff} picks after his rank.
              </button>
            )}
            {reach && (
              <button type="button" className="btn-link small" onClick={() => onPlayer(reach)}>
                🪝 Reach: {reach.name} at {mine.reach!.pickNo}, {-mine.reach!.diff} picks before his rank.
              </button>
            )}
          </div>
        )}
        <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
          <button className="btn btn-gold" onClick={onAgain}>
            <RotateCcw size={16} /> Run it back
          </button>
          <button className="btn btn-ghost" onClick={onQuit}>
            Change setup
          </button>
        </div>
      </Card>
      <Card className="flush" title="Projected finish">
        <ol className="report-list">
          {ranked.map((t, i) => {
            const o = outlook.get(t.id)!;
            const r = report.teams.find((x) => x.teamId === t.id)!;
            const picks = state.picks.filter((p) => p.teamId === t.id).map((p) => byId.get(p.playerId)?.name).filter(Boolean);
            return (
              <li key={t.id} className={t.id === state.userTeamId ? 'mine' : ''}>
                <span className={`report-grade g-${r.grade[0]}`}>{r.grade}</span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="row report-team">
                    <TeamAvatar team={botTeam(t, myTeam)} size={26} />
                    <strong className="ellipsis">{nameOf(t.id)}</strong>
                  </span>
                  <span className="small muted block">
                    #{i + 1} · {Math.round(o.mean)} projected pts ({Math.round(o.low)}–{Math.round(o.high)}) ·{' '}
                    {t.strategy ? STRATEGIES[t.strategy].label : 'You'}
                  </span>
                  <span className="tiny faint block">{picks.join(', ')}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </Card>
    </>
  );
}

function ordinalWord(n: number): string {
  return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][n - 1] ?? `#${n}`;
}
