import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Gift, Info, Lock, Minus, Pencil, Plus, Wand2 } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { canMovePlayers } from '../waivers';
import { Card, ErrorNote, Loading, TeamAvatar } from '../components/ui';
import { PlayerRow, type StatCell } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { CountUp } from '../components/CountUp';
import { useToast } from '../components/Toast';
import { sounds } from '../sound';
import { Sheet } from '../components/Sheet';
import { PlayerSearch, type SearchPlayer } from '../components/PlayerSearch';
import { GameMeta } from '../components/GameMeta';
import { SeedChip, useSeedNotes } from '../nfl';
import { seedWarnings } from '../../shared/seeding';
import type { PlayerInfo, ScoresResponse, TeamDetail, TeamWeekView } from '../../shared/types';
import { STARTER_SLOTS, isEligibleForSlot } from '../../shared/rules';
import { teamColor } from '../../shared/profile';
import { fillLineup, optimalLineup } from '../../shared/lineup';
import { lineupProblems } from '../../shared/lineup-check';
import { fmtCountdown, fmtDateTime, fmtPts1, nameHues } from '../format';
import { buzz } from '../fun';
import { AliveChip } from './Standings';
import { WrappedSheet } from '../components/WrappedCard';

type Selection = { kind: 'slot'; index: number } | { kind: 'bench'; playerId: string } | null;

export function TeamPage() {
  const { league, reload: reloadLeague } = useLeague();
  const noteFor = useSeedNotes(league.currentWeek);
  const teamId = Number(useParams().teamId);
  const [pollMs, setPollMs] = useState<number | undefined>();
  const detail = useApi<TeamDetail>(`/leagues/${league.id}/teams/${teamId}`, pollMs);
  const scores = useApi<ScoresResponse>(`/leagues/${league.id}/scores`);
  const [week, setWeek] = useState<number | null>(null);
  const [slots, setSlots] = useState<(string | null)[]>([]);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<Selection>(null);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const save = useAction();
  const drop = useAction();
  const addAction = useAction();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState<SearchPlayer | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [searchKey, setSearchKey] = useState(0);

  const data = detail.data;
  const view = data?.weeks.find((w) => w.week === week) ?? null;

  useEffect(() => {
    if (data && (week == null || !data.weeks.some((w) => w.week === week))) {
      setWeek(league.currentWeek ?? data.weeks[data.weeks.length - 1]?.week ?? null);
    }
  }, [data, week, league.currentWeek]);

  useEffect(() => {
    if (view) {
      setSlots(view.slots);
      setDirty(false);
      setSelected(null);
    }
    // Reset the editor when the week or saved lineup changes.
  }, [view?.week, JSON.stringify(view?.slots)]);

  // Keep points and box scores moving while games are on.
  useEffect(() => {
    const games = data?.weeks.filter((w) => !w.closed && w.games).flatMap((w) => Object.values(w.games!)) ?? [];
    setPollMs(games.some((g) => g.state === 'in') ? 60_000 : games.some((g) => g.state === 'pre') ? 5 * 60_000 : undefined);
  }, [data]);

  const rosterEntries = useMemo(() => {
    const entries = (data?.roster ?? []).map((p) => ({ playerId: p.id, positions: p.positions, rank: p.rank }));
    // Starters who already played this week stay in the lineup even after being dropped.
    const onRoster = new Set(entries.map((e) => e.playerId));
    for (const id of view?.slots ?? []) {
      const p = id && !onRoster.has(id) && view?.lockedIds.includes(id) ? data?.players[id] : null;
      if (p) entries.push({ playerId: p.id, positions: p.positions, rank: p.rank });
    }
    return entries;
  }, [data, view]);

  if (detail.error && !data) return <ErrorNote error={detail.error} />;
  if (!data || !view) return <Loading />;

  // Game-time locks: once a player's game starts he can't move, but the rest of the lineup can.
  const editable = data.canEdit && !view.closed;
  const lockedSet = new Set(view.lockedIds);
  const isLocked = (id: string | null) => id != null && (view.closed || lockedSet.has(id));
  const underway = view.locked && !view.closed;
  const weekInfo = league.weeks.find((w) => w.week === view.week);
  const starters = new Set(slots.filter((s): s is string => s != null));
  const bench = data.roster.filter((p) => !starters.has(p.id));
  const lookup = (id: string | null) => (id ? (data.roster.find((p) => p.id === id) ?? data.players[id] ?? null) : null);
  const lockAt = weekInfo?.lockAt ?? null;
  const nextLockAt = weekInfo?.nextLockAt ?? null;
  const allFinal = view.games ? Object.values(view.games).every((g) => g.state === 'post') : true;
  const canDrop = data.canEdit && canMovePlayers(league, teamId);
  const row = scores.data?.standings.find((s) => s.teamId === teamId);
  // Played (or playing) starters count their points so far; the rest their projections.
  const projectedTotal = view.projected
    ? slots.reduce((s, id) => s + (id ? (isLocked(id) ? (view.points[id] ?? 0) : (view.projected![id] ?? 0)) : 0), 0)
    : null;
  const liveTotal = slots.reduce((s, id) => s + (id ? (view.points[id] ?? 0) : 0), 0);
  const [hueA] = nameHues(data.team.name);
  const picked = teamColor(data.team.color);
  const teamGlow = picked ? `${picked.a}59` : `hsl(${hueA} 80% 60% / 0.35)`;

  // Like the leaderboard: points on top (0.0 until his game starts), his projection underneath.
  const statsFor = (id: string): StatCell[] => {
    const pts = view.points[id] ?? 0;
    const started = view.locked && isLocked(id);
    if (!view.projected) return view.locked ? [{ label: 'pts', value: pts, kind: pts >= 20 ? 'hot' : undefined }] : [];
    return [{ label: 'pts', value: pts, kind: !started ? 'proj' : pts >= 20 ? 'hot' : undefined, sub: `proj ${fmtPts1(view.projected[id] ?? 0)}` }];
  };

  const change = (next: (string | null)[]) => {
    setSlots(next);
    setDirty(true);
    setSelected(null);
    buzz(15);
  };

  const eligible = (slot: number, id: string | null) => {
    if (!id) return true;
    if (isLocked(id)) return false;
    const p = data.roster.find((x) => x.id === id);
    return p ? isEligibleForSlot(slot, p.positions) : false;
  };
  const lockedNote = (id: string) => {
    const p = lookup(id);
    toast(`${p?.name ?? 'That player'}’s game has started, so he’s locked`, '🔒');
    setSelected(null);
  };

  const tapSlot = (i: number) => {
    if (!editable) {
      const p = lookup(slots[i]);
      if (p) setSheetPlayer(p);
      return;
    }
    if (isLocked(slots[i])) return lockedNote(slots[i]!);
    if (!selected) return setSelected({ kind: 'slot', index: i });
    if (selected.kind === 'slot') {
      const j = selected.index;
      if (j === i) return setSelected(null);
      if (eligible(i, slots[j]) && eligible(j, slots[i])) {
        const next = [...slots];
        [next[i], next[j]] = [next[j], next[i]];
        return change(next);
      }
      return setSelected({ kind: 'slot', index: i });
    }
    if (eligible(i, selected.playerId)) {
      const next = [...slots];
      next[i] = selected.playerId;
      return change(next);
    }
    setSelected({ kind: 'slot', index: i });
  };

  const tapBench = (p: PlayerInfo) => {
    if (!editable) return setSheetPlayer(p);
    if (isLocked(p.id)) return lockedNote(p.id);
    if (selected?.kind === 'slot' && eligible(selected.index, p.id)) {
      const next = [...slots];
      next[selected.index] = p.id;
      return change(next);
    }
    setSelected(selected?.kind === 'bench' && selected.playerId === p.id ? null : { kind: 'bench', playerId: p.id });
  };

  const slotState = (i: number): 'selected' | 'target' | 'dim' | undefined => {
    if (!selected) return undefined;
    if (isLocked(slots[i])) return 'dim';
    if (selected.kind === 'slot') {
      if (selected.index === i) return 'selected';
      return eligible(i, slots[selected.index]) && eligible(selected.index, slots[i]) ? 'target' : 'dim';
    }
    return eligible(i, selected.playerId) ? 'target' : 'dim';
  };
  const benchState = (id: string): 'selected' | 'target' | 'dim' | undefined => {
    if (!selected) return undefined;
    if (isLocked(id)) return 'dim';
    if (selected.kind === 'bench') return selected.playerId === id ? 'selected' : undefined;
    return eligible(selected.index, id) ? 'target' : 'dim';
  };

  const optimize = () => {
    const next = view.projected
      ? optimalLineup(rosterEntries, (id) => view.projected![id] ?? 0, slots, isLocked)
      : fillLineup(slots, rosterEntries, isLocked);
    if (JSON.stringify(next) === JSON.stringify(slots)) {
      toast(view.projected ? 'Already your best projected lineup' : 'Every slot is already filled', '👌');
      return;
    }
    change(next);
    toast(view.projected ? 'Lineup optimized by projections' : 'Empty slots filled', '🪄');
  };

  const saveLineup = () =>
    save.run(async () => {
      const res = await api<TeamDetail>(`/leagues/${league.id}/teams/${teamId}/lineup/${view.week}`, {
        method: 'PUT',
        body: { slots },
      });
      detail.setData(res);
      setDirty(false);
      buzz([20, 40, 20]);
      sounds.confirm();
      toast(`${view.label} lineup saved`, '🔒');
    });

  // The commissioner manages any roster once the draft is done.
  const problems = lineupProblems({
    slots,
    roster: data.roster.map((p) => p.id),
    players: { ...data.players, ...Object.fromEntries(data.roster.map((p) => [p.id, p])) },
    games: view.games,
    lockedIds: view.lockedIds,
    projected: view.projected,
  });
  // Rest-risk and bye notes (labels only) for this week's starters.
  const starterInfo = slots.flatMap((id) => {
    const p = id ? lookup(id) : undefined;
    return p ? [{ id: p.id, name: p.name, team: p.team }] : [];
  });
  const seedLines = seedWarnings(starterInfo, noteFor, view.week, view.games != null);
  const canManage = league.isCommissioner && canMovePlayers(league, teamId);
  const managingOther = league.isCommissioner && teamId !== league.myTeamId;
  const quickRemove = canDrop && managingOther && removing;

  const removePlayer = (p: PlayerInfo) => {
    const starting = slots.includes(p.id);
    const question = managingOther ? `Remove ${p.name} from ${data.team.name}?` : `Drop ${p.name}?`;
    if (!window.confirm(`${question}${starting ? ' They’ll leave the lineup too.' : ''}`)) return;
    void drop.run(async () => {
      await api(`/leagues/${league.id}/transactions`, { body: { teamId, dropPlayerId: p.id } });
      setSheetPlayer(null);
      await detail.reload();
      sounds.drop();
      toast(managingOther ? `${p.name} removed from ${data.team.name}` : `${p.name} dropped`, '👋');
    });
  };

  const info = (p: PlayerInfo) => (
    <>
      {quickRemove && (
        <button
          className="icon-btn sm danger"
          aria-label={`Remove ${p.name} from ${data.team.name}`}
          disabled={drop.busy}
          onClick={(e) => {
            e.stopPropagation();
            removePlayer(p);
          }}
        >
          <Minus size={16} />
        </button>
      )}
      {!quickRemove && (
        <button
          className="icon-btn sm"
          aria-label={`About ${p.name}`}
          onClick={(e) => {
            e.stopPropagation();
            setSheetPlayer(p);
          }}
        >
          <Info size={16} />
        </button>
      )}
    </>
  );
  const full = data.roster.length >= league.rosterSize;
  const emptyBench = Math.max(0, league.benchSlots - bench.length);
  const closeAdd = () => {
    setAdding(false);
    setPending(null);
    setDropId(null);
    addAction.setError(null);
  };
  const addPlayer = (player: SearchPlayer, dropPlayerId: string | null) =>
    void addAction.run(async () => {
      await api(`/leagues/${league.id}/transactions`, { body: { teamId, addPlayerId: player.id, dropPlayerId } });
      setPending(null);
      setDropId(null);
      setSearchKey((n) => n + 1);
      await detail.reload();
      sounds.myPick();
      toast(`${player.name} added to ${data.team.name}`, '🖼️');
    });

  return (
    <div className="stack">
      {league.teams.length > 1 && (
        <nav className="team-switch" aria-label="Teams">
          {league.teams.map((t) => (
            <Link key={t.id} to={`/l/${league.id}/team/${t.id}`} className={`team-chip ${t.id === teamId ? 'on' : ''}`} aria-current={t.id === teamId ? 'page' : undefined}>
              <TeamAvatar team={t} size={24} />
              <span className="ellipsis">{t.id === league.myTeamId ? 'My team' : t.name}</span>
            </Link>
          ))}
        </nav>
      )}
      <section className="team-hero" style={{ ['--team-glow' as string]: teamGlow }}>
        <div className="team-hero-top">
          <TeamAvatar team={data.team} size={64} ring />
          <div className="grow">
            <h2 className="team-name">
              <span className="ellipsis">{data.team.name}</span>
              {data.canEdit && (
                <Link
                  className="icon-btn sm"
                  aria-label="Customize team"
                  to={`/l/${league.id}/profile${teamId === league.myTeamId ? '' : `?team=${teamId}`}`}
                >
                  <Pencil size={14} />
                </Link>
              )}
            </h2>
            {data.team.motto && <p className="team-motto">“{data.team.motto}”</p>}
            <p className="muted small">
              {data.team.managerName}
              {data.team.isCommissioner ? ' · commissioner 🎩' : data.team.isCoCommissioner ? ' · co-commissioner 🎩' : ''} · {data.roster.length}/{league.rosterSize} players
            </p>
            {scores.data?.alive?.counts[teamId] && <AliveChip phase={scores.data.alive.phase} count={scores.data.alive.counts[teamId]!} />}
          </div>
        </div>
        <div className="hero-stats">
          <div className="hero-stat">
            <small>Total</small>
            <b>{row ? <CountUp value={row.total} decimals={1} /> : '–'}</b>
          </div>
          <div className="hero-stat">
            <small>Rank</small>
            <b>
              {row ? `#${row.rank}` : '–'}
              <span className="muted small" style={{ fontWeight: 600 }}>
                {row ? ` of ${league.teams.length}` : ''}
              </span>
            </b>
          </div>
          <div className="hero-stat">
            <small>{view.closed ? view.label : underway ? 'Live' : view.label}</small>
            <b>{view.closed ? fmtPts1(view.total) : fmtPts1(liveTotal)}</b>
            {!view.closed && projectedTotal != null && <span className="muted small">proj {fmtPts1(projectedTotal)}</span>}
          </div>
        </div>
      </section>

      {scores.data?.weeks.some((w) => w.locked) && (
        <button className="btn btn-ghost btn-block" onClick={() => setWrappedOpen(true)}>
          <Gift size={16} /> {teamId === league.myTeamId ? 'Your season Wrapped' : `${data.team.name}’s season Wrapped`}
        </button>
      )}
      <WrappedSheet league={league} teamId={teamId} open={wrappedOpen} onClose={() => setWrappedOpen(false)} />

      {league.tradeMode !== 'off' && league.draftStatus === 'complete' && league.myTeamId != null && teamId !== league.myTeamId && (
        <Link className="btn btn-ghost btn-block" to={`/l/${league.id}/trades?with=${teamId}`}>
          <ArrowLeftRight size={16} /> Propose a trade
        </Link>
      )}

      {canManage && managingOther && (
        <div className="callout small row" style={{ gap: 10 }}>
          <span className="grow">
            🎩 <strong>Commissioner:</strong>{' '}
            {removing ? (
              <>
                tap <Minus size={12} style={{ verticalAlign: '-1px' }} /> next to a player to remove him.
              </>
            ) : (
              'add or remove players on this team. Moves show in the league feed.'
            )}
          </span>
          {!removing && (
            <button className="btn btn-small btn-gold" onClick={() => setAdding(true)}>
              <Plus size={15} /> Add
            </button>
          )}
          {canDrop && (
            <button className={`btn btn-small ${removing ? '' : 'btn-ghost'}`} onClick={() => setRemoving((r) => !r)}>
              {removing ? 'Done' : (
                <>
                  <Minus size={15} /> Remove
                </>
              )}
            </button>
          )}
        </div>
      )}

      <div className="week-strip" role="tablist" aria-label="Week">
        {data.weeks.map((w: TeamWeekView) => (
          <button
            key={w.week}
            role="tab"
            aria-selected={w.week === view.week}
            className={`week-chip ${w.week === view.week ? 'on' : ''}`}
            onClick={() => setWeek(w.week)}
          >
            <span>{w.label}</span>
            <strong>
              {w.locked ? fmtPts1(w.total) : w.week === league.currentWeek ? <span className="next">{w.projectedTotal != null ? `~${fmtPts1(w.projectedTotal)}` : 'Next'}</span> : ''}
            </strong>
          </button>
        ))}
      </div>

      {editable && data.roster.length > 0 && (problems.length > 0 || seedLines.length > 0) && (
        <div className={`lineup-warn ${[...problems, ...seedLines].some((p) => p.severity === 'high') ? 'high' : ''}`} role="status">
          <strong className="lineup-warn-title">
            <AlertTriangle size={16} /> Lineup check
          </strong>
          {problems.map((p) => (
            <div key={`${p.slot}:${p.kind}`} className="lineup-warn-row">
              <span className={`dot ${p.severity}`} aria-hidden="true" />
              <span className="grow">{p.message}</span>
              {p.swapId && lookup(p.swapId) && (
                <button
                  className="btn btn-small btn-ghost"
                  onClick={() => {
                    const next = [...slots];
                    next[p.slot] = p.swapId;
                    change(next);
                  }}
                >
                  Start {lookup(p.swapId)!.name.split(' ').slice(-1)[0]}
                </button>
              )}
            </div>
          ))}
          {seedLines.map((p) => (
            <div key={`seed:${p.playerId}`} className="lineup-warn-row">
              <span className={`dot ${p.severity}`} aria-hidden="true" />
              <span className="grow">{p.message}</span>
            </div>
          ))}
          {dirty && <span className="small muted">Save your lineup to lock in the change.</span>}
        </div>
      )}

      <Card
        className="flush"
        title={
          <>
            {view.closed && <Lock size={16} className="muted" />}
            {view.label}
          </>
        }
        actions={
          view.closed ? (
            <span className="pill">
              {allFinal ? 'Final' : 'Locked'} · {fmtPts1(view.total)} pts
            </span>
          ) : underway ? (
            <span className="muted small" title={fmtDateTime(nextLockAt)}>
              {nextLockAt ? `Next kickoff in ${fmtCountdown(nextLockAt)}` : 'Games under way'}
            </span>
          ) : (
            <span className="muted small" title={fmtDateTime(lockAt)}>
              {league.lockMode === 'game' && view.games ? 'Kickoff' : 'Locks'}{' '}
              {fmtCountdown(lockAt) ? `in ${fmtCountdown(lockAt)}` : 'when scheduled'}
            </span>
          )
        }
      >
        {editable && data.roster.length > 0 && (
          <div className="row between" style={{ padding: '0 16px 10px' }}>
            <span className="swap-hint">
              <ArrowLeftRight size={15} />
              {selected ? 'Now tap where they should go' : underway ? 'Swap anyone whose game hasn’t started' : 'Tap a player, then tap a spot to swap'}
            </span>
            <button className="btn btn-small" onClick={optimize}>
              <Wand2 size={15} /> {view.projected ? 'Optimize' : 'Auto-fill'}
            </button>
          </div>
        )}
        {!view.explicit && editable && data.roster.length > 0 && (
          <p className="muted small" style={{ padding: '0 16px 8px' }}>
            Carried over from your last lineup. It counts as-is, or make changes and save.
          </p>
        )}

        <div style={{ padding: '0 4px 6px' }}>
          {STARTER_SLOTS.map((slot, i) => {
            const p = lookup(slots[i] ?? null);
            const tag = (
              <span className={`slot-tag ${i === 0 ? 'sf' : ''}`} title={slot.label}>
                {i === 0 ? 'SUPER FLEX' : 'FLEX'}
              </span>
            );
            return p ? (
              <PlayerRow
                key={i}
                player={p}
                leading={tag}
                stats={statsFor(p.id)}
                line={view.lines[p.id]}
                detail={
                  <>
                    <GameMeta team={p.team} games={view.games} week={view.week} locked={underway && isLocked(p.id)} />
                    <SeedChip note={noteFor(p.team)} week={view.week} />
                  </>
                }
                state={slotState(i)}
                onClick={() => tapSlot(i)}
                label={editable ? `${slot.label} starter: ${p.name}` : p.name}
                trailing={editable || quickRemove ? info(p) : undefined}
              />
            ) : (
              <div key={i} className={`player-row has-hit ${slotState(i) ?? ''}`}>
                <button type="button" className="player-hit" onClick={() => tapSlot(i)} aria-label={`Empty ${slot.label} slot`}>
                  {tag}
                  <span className="empty-slot">{editable ? `Tap to fill · ${slot.label}` : 'Empty'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        className="flush"
        title={`Bench · ${bench.length}/${league.benchSlots}`}
        actions={
          canManage ? (
            <button className="btn btn-small" onClick={() => setAdding(true)}>
              <Plus size={15} /> Add player
            </button>
          ) : undefined
        }
      >
        {bench.length === 0 && emptyBench === 0 ? (
          <p className="muted" style={{ padding: '0 16px 16px' }}>
            Everyone is starting.
          </p>
        ) : (
          <div style={{ padding: '0 4px 6px' }}>
            {bench.map((p) => (
              <PlayerRow
                key={p.id}
                player={p}
                leading={<span className="slot-tag">BN</span>}
                stats={statsFor(p.id)}
                line={view.lines[p.id]}
                detail={
                  <>
                    <GameMeta team={p.team} games={view.games} week={view.week} locked={underway && isLocked(p.id)} />
                    <SeedChip note={noteFor(p.team)} week={view.week} />
                  </>
                }
                state={benchState(p.id)}
                onClick={() => tapBench(p)}
                label={editable ? `Bench: ${p.name}` : p.name}
                trailing={editable || quickRemove ? info(p) : undefined}
              />
            ))}
            {Array.from({ length: emptyBench }, (_, i) => (
              <div key={`empty${i}`} className="player-row">
                <span className="slot-tag">BN</span>
                <span className="empty-slot">{data.roster.length === 0 && league.draftStatus !== 'complete' ? 'Filled in the draft' : 'Empty'}</span>
              </div>
            ))}
          </div>
        )}
        <ErrorNote error={drop.error} />
      </Card>

      {editable && dirty && (
        <div className="save-bar" role="status">
          <span className="grow small">
            <strong>Unsaved lineup</strong>
            {projectedTotal != null && <span className="muted"> · proj {fmtPts1(projectedTotal)}</span>}
          </span>
          <button
            className="btn btn-small btn-ghost"
            onClick={() => {
              setSlots(view.slots);
              setDirty(false);
              setSelected(null);
            }}
          >
            Undo
          </button>
          <button className="btn btn-gold" disabled={save.busy} onClick={() => void saveLineup()}>
            {save.busy ? 'Saving…' : 'Save lineup'}
          </button>
        </div>
      )}
      <ErrorNote error={save.error} />

      <PlayerSheet
        league={league}
        player={sheetPlayer}
        onClose={() => setSheetPlayer(null)}
        actions={(d) =>
          canDrop && d.teamId === teamId ? (
            <button className="btn danger" disabled={drop.busy} onClick={() => removePlayer(d.player)}>
              {managingOther ? `Remove from ${data.team.name}` : `Drop ${d.player.name}`}
            </button>
          ) : null
        }
      />

      <Sheet open={adding} onClose={closeAdd} title={`Add to ${data.team.name}`}>
        {pending && full ? (
          <div className="stack-sm">
            <p className="muted small">
              The roster is full ({data.roster.length}/{league.rosterSize}). Choose who leaves to make room for <strong>{pending.name}</strong>.
            </p>
            <div>
              {data.roster.map((p) => (
                <PlayerRow key={p.id} player={p} state={dropId === p.id ? 'selected' : undefined} onClick={() => setDropId(p.id)} label={`Remove ${p.name}`} />
              ))}
            </div>
            <div className="row sheet-actions">
              <button className="btn btn-ghost" onClick={() => setPending(null)}>
                Back
              </button>
              <button className="btn btn-gold grow" disabled={!dropId || addAction.busy} onClick={() => addPlayer(pending, dropId)}>
                {dropId ? `Add ${pending.name}` : 'Choose who leaves'}
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-sm">
            <p className="muted small">
              Commissioner tool: add a free agent to this roster ({data.roster.length}/{league.rosterSize} players). It shows up in the league feed.
            </p>
            <PlayerSearch
              leagueId={league.id}
              availableOnly
              refreshKey={searchKey}
              action={(p: SearchPlayer) => (
                <button
                  className="icon-btn sm"
                  aria-label={`Add ${p.name} to ${data.team.name}`}
                  disabled={addAction.busy}
                  onClick={() => {
                    addAction.setError(null);
                    if (full) {
                      setPending(p);
                      setDropId(null);
                    } else addPlayer(p, null);
                  }}
                >
                  <Plus size={16} />
                </button>
              )}
            />
          </div>
        )}
        <ErrorNote error={addAction.error} />
      </Sheet>
    </div>
  );
}
