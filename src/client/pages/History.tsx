/**
 * The trophy room: this season's champion (or leader) and records, every past season, and
 * the commissioner's tools to add older seasons and start the next one.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Field, Loading, TeamAvatar } from '../components/ui';
import { Headshot } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { useToast } from '../components/Toast';
import { celebrate } from '../fun';
import type { HistoryEntry, HistoryResponse, PlayerInfo } from '../../shared/types';
import { fmtPts1 } from '../format';

type Draft = Omit<HistoryEntry, 'id'>;

export function HistoryPage() {
  const { league, reload: reloadLeague } = useLeague();
  const history = useApi<HistoryResponse>(`/leagues/${league.id}/history`);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const [editing, setEditing] = useState<HistoryEntry | 'new' | null>(null);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);
  const action = useAction();
  const toast = useToast();
  const navigate = useNavigate();

  if (history.error) return <ErrorNote error={history.error} />;
  if (!history.data) return <Loading />;
  const h = history.data;
  const a = h.awards;
  const leader = a.leader ? teamById.get(a.leader.teamId) : undefined;
  const runnerUp = a.runnerUp ? teamById.get(a.runnerUp.teamId) : undefined;
  const topWeekTeam = a.topWeek ? teamById.get(a.topWeek.teamId) : undefined;
  const topPlayer = a.topPlayer ? h.players[a.topPlayer.playerId] : undefined;
  const bestGame = a.bestGame ? h.players[a.bestGame.playerId] : undefined;
  const bestGameTeam = a.bestGame ? teamById.get(a.bestGame.teamId) : undefined;
  const weekName = (week: number) => league.weeks.find((w) => w.week === week)?.label ?? `Week ${week}`;

  const save = (entry: Draft, id: number | null) =>
    action.run(async () => {
      const res = await api<HistoryResponse>(`/leagues/${league.id}/history${id != null ? `/${id}` : ''}`, {
        method: id != null ? 'PUT' : 'POST',
        body: entry,
      });
      history.setData(res);
      setEditing(null);
      toast(id != null ? 'Season updated' : 'Season added to the trophy room', '🏆');
    });
  const remove = (entry: HistoryEntry) => {
    if (!window.confirm(`Take ${entry.season} out of the trophy room?`)) return;
    void action.run(async () => {
      history.setData(await api<HistoryResponse>(`/leagues/${league.id}/history/${entry.id}`, { method: 'DELETE' }));
    });
  };
  const renew = () => {
    if (!window.confirm(`Start the ${h.season + 1} season? Same teams and settings, a fresh draft, and this season goes into the trophy room.`)) return;
    void action.run(async () => {
      const out = await api<{ leagueId: string }>(`/leagues/${league.id}/renew`, { body: {} });
      celebrate('big');
      toast(`The ${h.season + 1} season is ready`, '🎉');
      await reloadLeague();
      navigate(`/l/${out.leagueId}`);
    });
  };

  return (
    <div className="stack">
      <section className="trophy-hero">
        <div className="trophy-icon" aria-hidden="true">
          🏆
        </div>
        <div className="grow" style={{ minWidth: 0 }}>
          <span className="trophy-kicker">{a.final ? `${h.season} champion` : `${h.season} season · leader so far`}</span>
          {leader ? (
            <>
              <h2 className="trophy-name">
                <TeamAvatar team={leader} size={30} /> <span className="ellipsis">{leader.name}</span>
              </h2>
              <span className="small muted">
                {leader.managerName} · {fmtPts1(a.leader!.total)} pts
                {runnerUp && ` · runner-up ${runnerUp.name} (${fmtPts1(a.runnerUp!.total)})`}
              </span>
            </>
          ) : (
            <h2 className="trophy-name">Nobody yet. The first week decides it.</h2>
          )}
        </div>
      </section>

      {(a.topWeek || topPlayer || bestGame) && (
        <div className="trophy-awards">
          {topPlayer && (
            <button type="button" className="trophy-award" onClick={() => setSheetPlayer(topPlayer)}>
              <span className="trophy-award-label">⭐ Top scorer</span>
              <span className="row" style={{ gap: 8 }}>
                <Headshot player={topPlayer} size={34} />
                <span style={{ minWidth: 0 }}>
                  <strong className="block ellipsis">{topPlayer.name}</strong>
                  <span className="small muted">{fmtPts1(a.topPlayer!.points)} pts as a starter</span>
                </span>
              </span>
            </button>
          )}
          {bestGame && (
            <button type="button" className="trophy-award" onClick={() => setSheetPlayer(bestGame)}>
              <span className="trophy-award-label">💥 Best game</span>
              <span className="row" style={{ gap: 8 }}>
                <Headshot player={bestGame} size={34} />
                <span style={{ minWidth: 0 }}>
                  <strong className="block ellipsis">{bestGame.name}</strong>
                  <span className="small muted">
                    {fmtPts1(a.bestGame!.points)} pts · {weekName(a.bestGame!.week)}
                    {bestGameTeam && ` · ${bestGameTeam.name}`}
                  </span>
                </span>
              </span>
            </button>
          )}
          {a.topWeek && topWeekTeam && (
            <Link to={`../team/${topWeekTeam.id}`} className="trophy-award">
              <span className="trophy-award-label">🔥 Highest week</span>
              <span className="row" style={{ gap: 8 }}>
                <TeamAvatar team={topWeekTeam} size={34} />
                <span style={{ minWidth: 0 }}>
                  <strong className="block ellipsis">{topWeekTeam.name}</strong>
                  <span className="small muted">
                    {fmtPts1(a.topWeek.points)} pts · {weekName(a.topWeek.week)}
                  </span>
                </span>
              </span>
            </Link>
          )}
        </div>
      )}

      {h.nextLeagueId && (
        <Link className="btn btn-gold btn-block" to={`/l/${h.nextLeagueId}`}>
          Go to the {h.season + 1} season →
        </Link>
      )}
      {h.canRenew && (
        <Card title={`Start the ${h.season + 1} season`}>
          <p className="muted small" style={{ marginTop: 0 }}>
            Same name, teams and settings. Managers keep their accounts and team PINs, the draft starts fresh, and this season’s champion
            goes into the trophy room. You’ll get a new invite link to share.
          </p>
          <button className="btn btn-gold btn-block" disabled={action.busy} onClick={renew}>
            <Trophy size={16} /> Start {h.season + 1}
          </button>
        </Card>
      )}

      <Card
        className="flush"
        title="Champions"
        actions={
          h.canEdit && editing == null ? (
            <button className="btn btn-small btn-ghost" onClick={() => setEditing('new')}>
              <Plus size={15} /> Add a season
            </button>
          ) : undefined
        }
      >
        {editing === 'new' && (
          <HistoryForm
            initial={{ season: h.season - 1 - h.seasons.length, champion: '', championManager: null, points: null, runnerUp: null, topScorer: null, topScorerPoints: null, note: null }}
            busy={action.busy}
            onCancel={() => setEditing(null)}
            onSave={(e) => void save(e, null)}
          />
        )}
        {h.seasons.length === 0 && editing !== 'new' ? (
          <Empty emoji="🏛️" title="No past seasons yet">
            {h.canEdit
              ? 'Been playing longer than this app? Add past champions with “Add a season”. Each new season you start carries the trophy room forward.'
              : 'Past champions show up here once a season ends.'}
          </Empty>
        ) : (
          <ol className="champions">
            {h.seasons.map((s) =>
              editing !== 'new' && editing?.id === s.id ? (
                <li key={s.id}>
                  <HistoryForm initial={s} busy={action.busy} onCancel={() => setEditing(null)} onSave={(e) => void save(e, s.id)} />
                </li>
              ) : (
                <li key={s.id} className="champion-row">
                  <span className="champion-season">{s.season}</span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <strong className="block ellipsis">🏆 {s.champion}</strong>
                    <span className="small muted block">
                      {[s.championManager, s.points != null ? `${fmtPts1(s.points)} pts` : null, s.runnerUp ? `runner-up ${s.runnerUp}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {s.topScorer && (
                      <span className="small muted block">
                        ⭐ {s.topScorer}
                        {s.topScorerPoints != null && ` · ${fmtPts1(s.topScorerPoints)} pts`}
                      </span>
                    )}
                    {s.note && <span className="small block trophy-note">“{s.note}”</span>}
                  </span>
                  {h.canEdit && (
                    <span className="row" style={{ gap: 4 }}>
                      <button className="icon-btn sm" aria-label={`Edit ${s.season}`} onClick={() => setEditing(s)}>
                        <Pencil size={14} />
                      </button>
                      <button className="icon-btn sm" aria-label={`Remove ${s.season}`} onClick={() => remove(s)}>
                        <Trash2 size={14} />
                      </button>
                    </span>
                  )}
                </li>
              ),
            )}
          </ol>
        )}
        <ErrorNote error={action.error} />
      </Card>
      {h.previousLeagueId && (
        <Link className="btn btn-ghost btn-block" to={`/l/${h.previousLeagueId}`}>
          ← The {h.season - 1} season
        </Link>
      )}
      <PlayerSheet league={league} player={sheetPlayer} onClose={() => setSheetPlayer(null)} />
    </div>
  );
}

function HistoryForm({ initial, busy, onSave, onCancel }: { initial: Draft; busy: boolean; onSave: (e: Draft) => void; onCancel: () => void }) {
  const [e, setE] = useState({
    season: String(initial.season),
    champion: initial.champion,
    championManager: initial.championManager ?? '',
    points: initial.points != null ? String(initial.points) : '',
    runnerUp: initial.runnerUp ?? '',
    topScorer: initial.topScorer ?? '',
    topScorerPoints: initial.topScorerPoints != null ? String(initial.topScorerPoints) : '',
    note: initial.note ?? '',
  });
  const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v));
  const set = (k: keyof typeof e) => (ev: React.ChangeEvent<HTMLInputElement>) => setE({ ...e, [k]: ev.target.value });
  return (
    <form
      className="history-form stack-sm"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSave({
          season: Number(e.season),
          champion: e.champion,
          championManager: e.championManager || null,
          points: num(e.points),
          runnerUp: e.runnerUp || null,
          topScorer: e.topScorer || null,
          topScorerPoints: num(e.topScorerPoints),
          note: e.note || null,
        });
      }}
    >
      <div className="history-grid">
        <Field label="Season">
          <input inputMode="numeric" value={e.season} onChange={set('season')} required />
        </Field>
        <Field label="Champion (team)">
          <input value={e.champion} onChange={set('champion')} maxLength={60} required />
        </Field>
        <Field label="Manager">
          <input value={e.championManager} onChange={set('championManager')} maxLength={60} />
        </Field>
        <Field label="Points">
          <input inputMode="decimal" value={e.points} onChange={set('points')} />
        </Field>
        <Field label="Runner-up">
          <input value={e.runnerUp} onChange={set('runnerUp')} maxLength={60} />
        </Field>
        <Field label="Top scorer (player)">
          <input value={e.topScorer} onChange={set('topScorer')} maxLength={60} />
        </Field>
        <Field label="His points">
          <input inputMode="decimal" value={e.topScorerPoints} onChange={set('topScorerPoints')} />
        </Field>
        <Field label="Note">
          <input value={e.note} onChange={set('note')} maxLength={200} placeholder="Won it on Monday night…" />
        </Field>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-small btn-gold" disabled={busy || !e.champion.trim() || !e.season}>
          Save
        </button>
        <button type="button" className="btn btn-small btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
