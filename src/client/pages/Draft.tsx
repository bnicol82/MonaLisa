import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, Loading, PlayerLabel, TeamAvatar } from '../components/ui';
import { PlayerSearch } from '../components/PlayerSearch';
import type { DraftState } from '../../shared/types';
import { snakeOrder } from '../../shared/draft';

export function DraftPage() {
  const { league, reload: reloadLeague } = useLeague();
  const draft = useApi<DraftState>(`/leagues/${league.id}/draft`, league.draftStatus === 'complete' ? undefined : 4000);
  const action = useAction();
  const [order, setOrder] = useState<number[] | null>(null);
  const draftStatus = draft.data?.status;

  // Keep the league header and tabs in step when the draft starts or finishes.
  useEffect(() => {
    if (draftStatus && draftStatus !== league.draftStatus) void reloadLeague();
  }, [draftStatus, league.draftStatus, reloadLeague]);

  if (draft.error) return <ErrorNote error={draft.error} />;
  if (!draft.data) return <Loading />;
  const d = draft.data;
  const teamById = new Map(league.teams.map((t) => [t.id, t]));
  const teamName = (id: number) => teamById.get(id)?.name ?? `Team ${id}`;
  const myTurn = d.onClock != null && (d.onClock.teamId === league.myTeamId || league.isCommissioner);

  const run = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      await Promise.all([draft.reload(), reloadLeague()]);
    });

  // ------------------------------------------------------------ pre-draft
  if (d.status === 'pre') {
    const current = order ?? d.order;
    const move = (i: number, delta: number) => {
      const next = [...current];
      const j = i + delta;
      if (j < 0 || j >= next.length) return;
      [next[i], next[j]] = [next[j], next[i]];
      setOrder(next);
    };
    return (
      <div className="stack">
        <Card title="Draft order" actions={<span className="muted small">Snake · {d.rounds} rounds</span>}>
          <ol className="order-list">
            {current.map((id, i) => {
              const team = teamById.get(id);
              return (
                <li key={id} className="list-row">
                  <span className="rank">{i + 1}</span>
                  {team && <TeamAvatar team={team} size={28} />}
                  <span className="grow">{teamName(id)}</span>
                  {league.isCommissioner && (
                    <span className="row">
                      <button className="btn btn-small btn-ghost" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                        ↑
                      </button>
                      <button
                        className="btn btn-small btn-ghost"
                        aria-label="Move down"
                        onClick={() => move(i, 1)}
                        disabled={i === current.length - 1}
                      >
                        ↓
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {league.isCommissioner ? (
            <div className="row wrap end">
              <button className="btn btn-ghost" disabled={action.busy} onClick={() => void run(async () => {
                await api(`/leagues/${league.id}/draft/order`, { body: { randomize: true } });
                setOrder(null);
              })}>
                Randomize
              </button>
              {order && (
                <button className="btn btn-ghost" disabled={action.busy} onClick={() => void run(async () => {
                  await api(`/leagues/${league.id}/draft/order`, { body: { order } });
                  setOrder(null);
                })}>
                  Save order
                </button>
              )}
              <button
                className="btn btn-gold"
                disabled={action.busy || league.teams.length < 2}
                onClick={() => {
                  if (!window.confirm(`Start the draft with ${league.teams.length} teams? Teams can’t be added afterwards.`)) return;
                  void run(async () => {
                    if (order) await api(`/leagues/${league.id}/draft/order`, { body: { order } });
                    setOrder(null);
                    await api(`/leagues/${league.id}/draft/start`, { body: {} });
                  });
                }}
              >
                Start draft
              </button>
            </div>
          ) : (
            <p className="muted">The commissioner will start the draft once everyone has joined.</p>
          )}
          <ErrorNote error={action.error} />
          {league.benchAuto && league.teams.length !== league.maxTeams && (
            <p className="muted small">
              Bench size follows the number of teams when the draft starts ({league.teams.length} teams right now).
            </p>
          )}
        </Card>
      </div>
    );
  }

  // ------------------------------------------------------ live / complete
  const slots = snakeOrder(d.order, d.rounds);
  const pickByNo = new Map(d.picks.map((p) => [p.pickNo, p]));

  return (
    <div className="stack">
      {d.status === 'drafting' && d.onClock && (
        <div className={`callout ${d.onClock.teamId === league.myTeamId ? 'callout-gold' : ''}`}>
          Round {d.onClock.round}, pick {d.onClock.pickNo}: <strong>{teamName(d.onClock.teamId)}</strong> is on the clock
          {d.onClock.teamId === league.myTeamId ? ' — that’s you!' : '.'}
          {league.isCommissioner && (
            <button className="btn btn-small btn-link" disabled={action.busy || d.picks.length === 0} onClick={() => void run(() => api(`/leagues/${league.id}/draft/undo`, { body: {} }))}>
              Undo last pick
            </button>
          )}
        </div>
      )}
      {d.status === 'complete' && <div className="callout">The draft is complete. Set your lineup on the My team tab.</div>}
      <ErrorNote error={action.error} />

      <Card title="Draft board">
        <div className="table-scroll">
          <table className="table board">
            <thead>
              <tr>
                <th>Rd</th>
                {d.order.map((id) => (
                  <th key={id}>{teamName(id)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: d.rounds }, (_, r) => (
                <tr key={r}>
                  <td className="muted">{r + 1}</td>
                  {d.order.map((teamId) => {
                    const slot = slots.find((s) => s.round === r + 1 && s.teamId === teamId)!;
                    const pick = pickByNo.get(slot.pickNo);
                    const onClock = d.onClock?.pickNo === slot.pickNo;
                    return (
                      <td key={teamId} className={`board-cell ${onClock ? 'on-clock' : ''} ${pick ? `pos-bg-${d.players[pick.playerId]?.position ?? ''}` : ''}`}>
                        {pick ? (
                          <PlayerLabel player={d.players[pick.playerId]} fallbackId={pick.playerId} />
                        ) : (
                          <span className="muted small">{onClock ? 'On the clock' : `#${slot.pickNo}`}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {d.status === 'drafting' && (
        <Card title="Available players">
          <PlayerSearch
            leagueId={league.id}
            availableOnly
            refreshKey={d.picks.length}
            action={(p) =>
              myTurn ? (
                <button
                  className="btn btn-small btn-gold"
                  disabled={action.busy}
                  onClick={() => void run(() => api(`/leagues/${league.id}/draft/pick`, { body: { playerId: p.id } }))}
                >
                  Draft
                </button>
              ) : null
            }
          />
        </Card>
      )}
    </div>
  );
}
