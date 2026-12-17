import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeftRight, Info, Lock, Pencil, Plus, Wand2 } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, Loading, TeamAvatar } from '../components/ui';
import { PlayerRow, type StatCell } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { CountUp } from '../components/CountUp';
import { useToast } from '../components/Toast';
import { Sheet } from '../components/Sheet';
import { PlayerSearch, type SearchPlayer } from '../components/PlayerSearch';
import type { PlayerInfo, ScoresResponse, TeamDetail, TeamWeekView } from '../../shared/types';
import { STARTER_SLOTS, isEligibleForSlot } from '../../shared/rules';
import { fillLineup, optimalLineup } from '../../shared/lineup';
import { fmtCountdown, fmtDateTime, fmtPts1, nameHues } from '../format';
import { buzz } from '../fun';

type Selection = { kind: 'slot'; index: number } | { kind: 'bench'; playerId: string } | null;

export function TeamPage() {
  const { league, reload: reloadLeague } = useLeague();
  const teamId = Number(useParams().teamId);
  const detail = useApi<TeamDetail>(`/leagues/${league.id}/teams/${teamId}`);
  const scores = useApi<ScoresResponse>(`/leagues/${league.id}/scores`);
  const [week, setWeek] = useState<number | null>(null);
  const [slots, setSlots] = useState<(string | null)[]>([]);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<Selection>(null);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState('');
  const save = useAction();
  const drop = useAction();
  const rename = useAction();
  const addAction = useAction();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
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

  const rosterEntries = useMemo(
    () => (data?.roster ?? []).map((p) => ({ playerId: p.id, positions: p.positions, rank: p.rank })),
    [data],
  );

  if (detail.error) return <ErrorNote error={detail.error} />;
  if (!data || !view) return <Loading />;

  const editable = data.canEdit && !view.locked;
  const starters = new Set(slots.filter((s): s is string => s != null));
  const bench = data.roster.filter((p) => !starters.has(p.id));
  const lookup = (id: string | null) => (id ? (data.roster.find((p) => p.id === id) ?? data.players[id] ?? null) : null);
  const lockAt = league.weeks.find((w) => w.week === view.week)?.lockAt ?? null;
  const canDrop = data.canEdit && league.draftStatus === 'complete' && (league.allowFreeAgency || league.isCommissioner);
  const row = scores.data?.standings.find((s) => s.teamId === teamId);
  const projectedTotal = view.projected ? slots.reduce((s, id) => s + (id ? (view.projected![id] ?? 0) : 0), 0) : null;
  const [hueA] = nameHues(data.team.name);

  const statsFor = (id: string): StatCell[] =>
    view.locked
      ? [{ label: 'pts', value: view.points[id] ?? 0, kind: (view.points[id] ?? 0) >= 20 ? 'hot' : undefined }]
      : view.projected
        ? [{ label: 'proj', value: view.projected[id] ?? 0, kind: 'proj' }]
        : [];

  const change = (next: (string | null)[]) => {
    setSlots(next);
    setDirty(true);
    setSelected(null);
    buzz(15);
  };

  const eligible = (slot: number, id: string | null) => {
    if (!id) return true;
    const p = data.roster.find((x) => x.id === id);
    return p ? isEligibleForSlot(slot, p.positions) : false;
  };

  const tapSlot = (i: number) => {
    if (!editable) {
      const p = lookup(slots[i]);
      if (p) setSheetPlayer(p);
      return;
    }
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
    if (selected?.kind === 'slot' && eligible(selected.index, p.id)) {
      const next = [...slots];
      next[selected.index] = p.id;
      return change(next);
    }
    setSelected(selected?.kind === 'bench' && selected.playerId === p.id ? null : { kind: 'bench', playerId: p.id });
  };

  const slotState = (i: number): 'selected' | 'target' | 'dim' | undefined => {
    if (!selected) return undefined;
    if (selected.kind === 'slot') {
      if (selected.index === i) return 'selected';
      return eligible(i, slots[selected.index]) && eligible(selected.index, slots[i]) ? 'target' : 'dim';
    }
    return eligible(i, selected.playerId) ? 'target' : 'dim';
  };
  const benchState = (id: string): 'selected' | 'target' | 'dim' | undefined => {
    if (!selected) return undefined;
    if (selected.kind === 'bench') return selected.playerId === id ? 'selected' : undefined;
    return eligible(selected.index, id) ? 'target' : 'dim';
  };

  const optimize = () => {
    const next = view.projected
      ? optimalLineup(rosterEntries, (id) => view.projected![id] ?? 0, slots)
      : fillLineup(slots, rosterEntries);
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
      toast(`${view.label} lineup saved`, '🔒');
    });

  const info = (p: PlayerInfo) => (
    <button className="icon-btn sm" aria-label={`About ${p.name}`} onClick={() => setSheetPlayer(p)}>
      <Info size={16} />
    </button>
  );

  // The commissioner manages any roster once the draft is done.
  const canManage = league.isCommissioner && league.draftStatus === 'complete';
  const managingOther = league.isCommissioner && teamId !== league.myTeamId;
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
      <section className="team-hero" style={{ ['--team-glow' as string]: `hsl(${hueA} 80% 60% / 0.35)` }}>
        <div className="team-hero-top">
          <TeamAvatar team={data.team} size={64} ring />
          <div className="grow">
            {editingName ? (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void rename.run(async () => {
                    await api(`/leagues/${league.id}/teams/${teamId}`, { method: 'PATCH', body: { name } });
                    setEditingName(false);
                    await Promise.all([detail.reload(), reloadLeague()]);
                    toast('New name, same greatness', '✍️');
                  });
                }}
              >
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus aria-label="Team name" />
                <button className="btn btn-small btn-gold">Save</button>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setEditingName(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <h2 className="team-name">
                <span className="ellipsis">{data.team.name}</span>
                {data.canEdit && (
                  <button
                    className="icon-btn sm"
                    aria-label="Rename team"
                    onClick={() => {
                      setName(data.team.name);
                      setEditingName(true);
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                )}
              </h2>
            )}
            <p className="muted small">
              {data.team.managerName}
              {data.team.isCommissioner ? ' · commissioner 🎩' : ''} · {data.roster.length}/{league.rosterSize} players
            </p>
            <ErrorNote error={rename.error} />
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
            <small>{view.locked ? `${view.label}` : 'Projected'}</small>
            <b>{view.locked ? fmtPts1(view.total) : fmtPts1(projectedTotal)}</b>
          </div>
        </div>
      </section>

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

      <Card
        className="flush"
        title={
          <>
            {view.locked && <Lock size={16} className="muted" />}
            {view.label}
          </>
        }
        actions={
          view.locked ? (
            <span className="pill">Final · {fmtPts1(view.total)} pts</span>
          ) : (
            <span className="muted small" title={fmtDateTime(lockAt)}>
              Locks {fmtCountdown(lockAt) ? `in ${fmtCountdown(lockAt)}` : 'when scheduled'}
            </span>
          )
        }
      >
        {editable && data.roster.length > 0 && (
          <div className="row between" style={{ padding: '0 16px 10px' }}>
            <span className="swap-hint">
              <ArrowLeftRight size={15} />
              {selected ? 'Now tap where they should go' : 'Tap a player, then tap a spot to swap'}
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
                state={slotState(i)}
                onClick={() => tapSlot(i)}
                label={editable ? `${slot.label} starter: ${p.name}` : p.name}
                trailing={editable ? info(p) : undefined}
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
                state={benchState(p.id)}
                onClick={() => tapBench(p)}
                label={editable ? `Bench: ${p.name}` : p.name}
                trailing={editable ? info(p) : undefined}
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
            <button
              className="btn danger"
              disabled={drop.busy}
              onClick={() => {
                const starting = slots.includes(d.player.id);
                const question = managingOther ? `Remove ${d.player.name} from ${data.team.name}?` : `Drop ${d.player.name}?`;
                if (!window.confirm(`${question}${starting ? ' They’ll leave the lineup too.' : ''}`)) return;
                void drop.run(async () => {
                  await api(`/leagues/${league.id}/transactions`, { body: { teamId, dropPlayerId: d.player.id } });
                  setSheetPlayer(null);
                  await detail.reload();
                  toast(managingOther ? `${d.player.name} removed from ${data.team.name}` : `${d.player.name} dropped`, '👋');
                });
              }}
            >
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
