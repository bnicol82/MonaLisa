import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, Loading, PlayerLabel, TeamAvatar } from '../components/ui';
import type { TeamDetail } from '../../shared/types';
import { STARTER_SLOTS, isEligibleForSlot } from '../../shared/rules';
import { fillLineup } from '../../shared/lineup';
import { fmtDateTime, fmtPoints } from '../format';

export function TeamPage() {
  const { league, reload: reloadLeague } = useLeague();
  const teamId = Number(useParams().teamId);
  const detail = useApi<TeamDetail>(`/leagues/${league.id}/teams/${teamId}`);
  const [week, setWeek] = useState<number | null>(null);
  const [slots, setSlots] = useState<(string | null)[]>([]);
  const [dirty, setDirty] = useState(false);
  const save = useAction();
  const drop = useAction();
  const rename = useAction();
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState('');

  const data = detail.data;
  const view = data?.weeks.find((w) => w.week === week) ?? null;

  useEffect(() => {
    if (data && week == null) setWeek(league.currentWeek ?? data.weeks[data.weeks.length - 1]?.week ?? null);
  }, [data, week, league.currentWeek]);

  useEffect(() => {
    if (view) {
      setSlots(view.slots);
      setDirty(false);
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
  const lookup = (id: string | null) => (id ? (data.players[id] ?? data.roster.find((p) => p.id === id) ?? null) : null);
  const lockInfo = league.weeks.find((w) => w.week === view.week);
  const canDrop = data.canEdit && league.draftStatus === 'complete' && (league.allowFreeAgency || league.isCommissioner);

  const setSlot = (i: number, playerId: string | null) => {
    const next = [...slots];
    const from = playerId ? next.indexOf(playerId) : -1;
    const previous = next[i];
    next[i] = playerId;
    if (from !== -1 && from !== i) {
      // Swap: the player who was here moves to the vacated slot if allowed.
      const prev = previous ? data.roster.find((p) => p.id === previous) : null;
      next[from] = prev && isEligibleForSlot(from, prev.positions) ? previous : null;
    }
    setSlots(next);
    setDirty(true);
  };

  const saveLineup = () =>
    save.run(async () => {
      const res = await api<TeamDetail>(`/leagues/${league.id}/teams/${teamId}/lineup/${view.week}`, {
        method: 'PUT',
        body: { slots },
      });
      detail.setData(res);
      setDirty(false);
    });

  return (
    <div className="stack">
      <div className="team-head">
        <TeamAvatar team={data.team} size={48} />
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
                });
              }}
            >
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
              <button className="btn btn-small">Save</button>
              <button type="button" className="btn btn-small btn-link" onClick={() => setEditingName(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <h2 className="team-name">
              {data.team.name}
              {data.canEdit && (
                <button
                  className="btn btn-link btn-small"
                  onClick={() => {
                    setName(data.team.name);
                    setEditingName(true);
                  }}
                >
                  Rename
                </button>
              )}
            </h2>
          )}
          <p className="muted small">
            {data.team.managerName}
            {data.team.isCommissioner ? ' · commissioner' : ''} · {data.roster.length}/{league.rosterSize} players
          </p>
          <ErrorNote error={rename.error} />
        </div>
      </div>

      <div className="week-strip" role="tablist" aria-label="Week">
        {data.weeks.map((w) => (
          <button
            key={w.week}
            role="tab"
            aria-selected={w.week === view.week}
            className={`week-chip ${w.week === view.week ? 'on' : ''} ${w.locked ? 'locked' : ''}`}
            onClick={() => setWeek(w.week)}
          >
            <span>{w.label}</span>
            <strong>{w.locked ? fmtPoints(w.total) : w.week === league.currentWeek ? 'Next' : ''}</strong>
          </button>
        ))}
      </div>

      <Card
        title={`${view.label} lineup`}
        actions={
          view.locked ? (
            <span className="badge">Locked · {fmtPoints(view.total)} pts</span>
          ) : (
            <span className="muted small">Locks {fmtDateTime(lockInfo?.lockAt ?? null)}</span>
          )
        }
      >
        {!view.explicit && !view.locked && data.roster.length > 0 && (
          <p className="muted small">Carried over from an earlier week (or set automatically). Save to make it this week’s lineup.</p>
        )}
        <ul className="slot-list">
          {STARTER_SLOTS.map((slot, i) => {
            const pid = slots[i] ?? null;
            const player = lookup(pid);
            const eligible = data.roster.filter((p) => isEligibleForSlot(i, p.positions));
            return (
              <li key={i} className="slot-row starter-row">
                <span className="slot-label" title={slot.label}>
                  {slot.label}
                </span>
                {editable ? (
                  <select
                    aria-label={`Starter ${i + 1}`}
                    value={pid ?? ''}
                    onChange={(e) => setSlot(i, e.target.value || null)}
                    className="grow"
                  >
                    <option value="">— Empty —</option>
                    {eligible.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.position} · {p.name}
                        {p.team && p.position !== 'DEF' ? ` (${p.team})` : ''}
                        {p.injury ? ` — ${p.injury}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="grow">
                    <PlayerLabel player={player} fallbackId={pid} />
                  </span>
                )}
                <span className="num pts">{view.locked ? fmtPoints(pid ? (view.points[pid] ?? 0) : 0) : ''}</span>
              </li>
            );
          })}
        </ul>
        {editable && (
          <div className="row end">
            <ErrorNote error={save.error} />
            <button
              className="btn btn-ghost"
              onClick={() => {
                setSlots(fillLineup(slots, rosterEntries));
                setDirty(true);
              }}
            >
              Fill empty slots
            </button>
            <button className="btn btn-gold" disabled={save.busy || (!dirty && view.explicit)} onClick={() => void saveLineup()}>
              {save.busy ? 'Saving…' : 'Save lineup'}
            </button>
          </div>
        )}
      </Card>

      <Card title="Bench">
        {bench.length === 0 ? (
          <p className="muted">{data.roster.length === 0 ? 'No players yet — they arrive with the draft.' : 'Everyone is starting.'}</p>
        ) : (
          <ul className="slot-list">
            {bench.map((p) => (
              <li key={p.id} className="slot-row">
                <span className="slot-label">Bench</span>
                <span className="grow">
                  <PlayerLabel player={p} />
                </span>
                <span className="num pts muted">{view.locked ? fmtPoints(view.points[p.id] ?? 0) : ''}</span>
                {canDrop && (
                  <button
                    className="btn btn-small btn-link danger"
                    disabled={drop.busy}
                    onClick={() => {
                      if (!window.confirm(`Drop ${p.name}?`)) return;
                      void drop.run(async () => {
                        await api(`/leagues/${league.id}/transactions`, { body: { teamId, dropPlayerId: p.id } });
                        await detail.reload();
                      });
                    }}
                  >
                    Drop
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <ErrorNote error={drop.error} />
        {canDrop && <p className="muted small">To drop a starter, move them to the bench first. Pick up players on the Players tab.</p>}
      </Card>
    </div>
  );
}
