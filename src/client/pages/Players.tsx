import { useState } from 'react';
import { ArrowDown, ArrowUp, ListPlus, Plus, X } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, PosBadge, Segmented } from '../components/ui';
import { PlayerSearch, type SearchPlayer } from '../components/PlayerSearch';
import { PlayerSheet } from '../components/PlayerSheet';
import { Headshot, PlayerRow } from '../components/PlayerRow';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { MAX_WAIVER_CLAIMS, type PlayerInfo, type TeamDetail, type TrendingResponse, type WaiverClaim, type WaiverState } from '../../shared/types';
import { WaiverCard } from '../components/Waivers';
import { TransactionsCard } from '../components/Transactions';
import { canMovePlayers, myWaiverTurn } from '../waivers';
import { celebrate } from '../fun';
import { sounds } from '../sound';
import { fmtCount } from '../format';
import { QueueStar, useDraftQueue } from '../components/DraftQueue';

export function PlayersPage() {
  const { league, reload } = useLeague();
  // Before and during the draft, stars here build the draft queue (the watch list).
  const queueOn = league.myTeamId != null && league.draftStatus !== 'complete';
  const draftQueue = useDraftQueue(league.id, queueOn, null);
  const [filter, setFilter] = useState<'available' | 'all'>('available');
  const [pending, setPending] = useState<PlayerInfo | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const [refresh, setRefresh] = useState(0);
  // Who gets the player: your team, or (commissioner) any team.
  const [targetId, setTargetId] = useState<number | null>(league.myTeamId);
  const mine = useApi<TeamDetail>(targetId != null ? `/leagues/${league.id}/teams/${targetId}` : null);
  const action = useAction();
  const toast = useToast();
  const teamName = (id: number) => league.teams.find((t) => t.id === id)?.name ?? '';

  const waivers = useApi<WaiverState>(league.waivers.mode === 'waivers' ? `/leagues/${league.id}/waivers` : null, 30_000);
  // The commissioner can add free agents to any team once the draft is done.
  const addTargets = league.teams.filter((t) => canMovePlayers(league, t.id));
  const faOpen = addTargets.length > 0;
  const forOther = targetId != null && targetId !== league.myTeamId;
  const roster = mine.data?.roster ?? [];
  const full = roster.length >= league.rosterSize;
  const nextWeek = mine.data?.weeks.find((w) => w.projected != null);

  // Weekly waivers: line up "add X, drop Y" claims (with backups) before your turn; they run the
  // moment it starts.
  const onWaivers = league.waivers.mode === 'waivers' && league.draftStatus === 'complete' && league.myTeamId != null;
  const claims = useApi<WaiverClaim[]>(onWaivers ? `/leagues/${league.id}/waivers/claims` : null);
  const canQueue = onWaivers && (league.allowFreeAgency || league.isCommissioner) && !myWaiverTurn(league);
  const [queueing, setQueueing] = useState(false);
  const queued = claims.data ?? [];
  const queueFull = queued.length >= MAX_WAIVER_CLAIMS;

  const startQueue = (p: PlayerInfo) => {
    setSheetPlayer(null);
    setTargetId(league.myTeamId);
    setQueueing(true);
    setPending(p);
    setDropId(null);
    action.setError(null);
  };

  const saveClaims = (list: { addPlayerId: string; dropPlayerId: string | null }[], done?: string) =>
    action.run(async () => {
      await api(`/leagues/${league.id}/waivers/claims`, { method: 'PUT', body: { claims: list } });
      setPending(null);
      setDropId(null);
      // Saving on your own turn runs the queue right away.
      await Promise.all([claims.reload(), mine.reload(), waivers.reload(), reload()]);
      setRefresh((n) => n + 1);
      if (done) toast(done, '📋');
    });
  const asInput = (list: WaiverClaim[]) => list.map((c) => ({ addPlayerId: c.add.id, dropPlayerId: c.drop?.id ?? null }));

  const startAdd = (p: PlayerInfo) => {
    setSheetPlayer(null);
    setQueueing(false);
    if (targetId == null || !addTargets.some((t) => t.id === targetId)) setTargetId(addTargets[0]?.id ?? null);
    setPending(p);
    setDropId(null);
    action.setError(null);
  };

  const add = (player: PlayerInfo, drop: string | null) =>
    action.run(async () => {
      await api(`/leagues/${league.id}/transactions`, {
        body: { teamId: targetId, addPlayerId: player.id, dropPlayerId: drop },
      });
      setPending(null);
      setDropId(null);
      setRefresh((n) => n + 1);
      await Promise.all([mine.reload(), waivers.reload(), reload()]);
      sounds.myPick();
      if (forOther) toast(`${player.name} added to ${teamName(targetId!)}`, '🎩');
      else {
        celebrate('small');
        toast(`${player.name} joins the gallery`, '🖼️');
      }
    });

  let note: string | null = null;
  if (league.myTeamId == null) note = 'Sign in to your team to pick up players.';
  else if (league.draftStatus !== 'complete') note = 'Free agency opens once the draft is complete.';
  else if (!league.allowFreeAgency && !league.isCommissioner) note = 'Free agency is turned off in this league.';
  else if (league.waivers.mode === 'waivers' && !faOpen) {
    note = league.waivers.open ? 'You can pick up a player when it’s your waiver turn.' : 'Rosters are locked until waivers open.';
  }

  return (
    <div className="stack">
      <div className="row between">
        <h2>Players</h2>
        <Segmented
          label="Which players"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'available', label: 'Available' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      {waivers.data && (
        <WaiverCard
          league={league}
          state={waivers.data}
          reload={async () => {
            await Promise.all([waivers.reload(), reload()]);
          }}
        />
      )}
      {note && !waivers.data && <div className="callout small">{note}</div>}
      {onWaivers && (queued.length > 0 || canQueue) && (
        <ClaimQueue
          claims={queued}
          busy={action.busy}
          onSave={(list, done) => void saveClaims(asInput(list), done)}
        />
      )}
      {league.draftStatus === 'complete' && <TransactionsCard league={league} refreshKey={refresh} />}
      <Trending leagueId={league.id} teamName={teamName} onPlayer={setSheetPlayer} />
      <Card>
        <PlayerSearch
          leagueId={league.id}
          availableOnly={filter === 'available'}
          refreshKey={refresh}
          ownerName={teamName}
          onPlayer={(p) => setSheetPlayer(p)}
          queueIds={queueOn ? draftQueue.ids : undefined}
          action={(p: SearchPlayer) =>
            queueOn ? (
              p.teamId == null ? <QueueStar queue={draftQueue} player={p} /> : null
            ) : p.teamId == null && (faOpen || canQueue) ? (
              <span className="row" style={{ gap: 2 }}>
                {canQueue && !queueFull && !queued.some((c) => c.add.id === p.id) && (
                  <button className="icon-btn" aria-label={`Queue a claim for ${p.name}`} title="Queue a waiver claim" onClick={() => startQueue(p)} style={{ color: 'var(--gold)' }}>
                    <ListPlus size={20} />
                  </button>
                )}
                {faOpen && (
                  <button className="icon-btn" aria-label={`Add ${p.name}`} onClick={() => startAdd(p)} style={{ color: 'var(--mint)' }}>
                    <Plus size={20} />
                  </button>
                )}
              </span>
            ) : null
          }
        />
      </Card>

      <PlayerSheet
        league={league}
        player={sheetPlayer}
        onClose={() => setSheetPlayer(null)}
        actions={(d) =>
          d.teamId == null && (faOpen || canQueue) ? (
            <>
              {faOpen && (
                <button className="btn btn-gold" onClick={() => startAdd(d.player)}>
                  <Plus size={18} /> Add {d.player.name}
                </button>
              )}
              {canQueue && !queueFull && !queued.some((c) => c.add.id === d.player.id) && (
                <button className={faOpen ? 'btn btn-ghost' : 'btn btn-gold'} onClick={() => startQueue(d.player)}>
                  <ListPlus size={18} /> Queue a waiver claim
                </button>
              )}
            </>
          ) : null
        }
      />

      <Sheet open={pending != null} onClose={() => setPending(null)} title={pending ? (queueing ? `Queue a claim for ${pending.name}` : `Add ${pending.name}`) : ''}>
        {pending && (
          <div className="stack">
            <PlayerRow player={pending} />
            {queueing && (
              <p className="small muted">
                It runs the moment your waiver turn starts. If {pending.name} is gone by then, your next claim is tried. One claim goes through per
                turn; the rest are cleared.
              </p>
            )}
            {!queueing && league.isCommissioner && addTargets.length > 1 && (
              <label className="field">
                <span className="field-label">Add to</span>
                <select
                  value={targetId ?? ''}
                  onChange={(e) => {
                    setTargetId(Number(e.target.value));
                    setDropId(null);
                  }}
                >
                  {addTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id === league.myTeamId ? `${t.name} (you)` : t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mine.loading ? null : full ? (
              <div className="stack-sm">
                <p className="small muted">
                  {forOther ? `${teamName(targetId!)}’s` : 'Your'} roster is full ({league.rosterSize}). Tap a player to drop:
                </p>
                <div>
                  {roster.map((p) => (
                    <PlayerRow
                      key={p.id}
                      player={p}
                      onClick={() => setDropId(p.id)}
                      state={dropId === p.id ? 'selected' : undefined}
                      stats={nextWeek?.projected ? [{ label: 'proj', value: nextWeek.projected[p.id] ?? 0, kind: 'proj' }] : []}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <p className="small muted">
                {forOther ? `There’s room on ${teamName(targetId!)}’s roster.` : 'There’s room on your roster.'} They’ll start on the bench.
              </p>
            )}
            <ErrorNote error={action.error} />
            <div className="row end">
              <button className="btn btn-ghost" onClick={() => setPending(null)}>
                Cancel
              </button>
              {queueing ? (
                <button
                  className="btn btn-gold"
                  disabled={action.busy || (full && !dropId)}
                  onClick={() =>
                    void saveClaims(
                      [...asInput(queued), { addPlayerId: pending.id, dropPlayerId: full ? dropId : null }],
                      `${pending.name} queued (#${queued.length + 1})`,
                    )
                  }
                >
                  {full ? (dropId ? `Queue: drop ${roster.find((p) => p.id === dropId)?.name ?? ''}` : 'Choose a drop') : 'Queue claim'}
                </button>
              ) : (
                <button className="btn btn-gold" disabled={action.busy || (full && !dropId)} onClick={() => void add(pending, full ? dropId : null)}>
                  {full ? (dropId ? `Add & drop ${roster.find((p) => p.id === dropId)?.name ?? ''}` : 'Choose a drop') : 'Add player'}
                </button>
              )}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

/** Your queued waiver claims, in order: move them up or down, or take one out. */
function ClaimQueue({
  claims,
  busy,
  onSave,
}: {
  claims: WaiverClaim[];
  busy: boolean;
  onSave: (list: WaiverClaim[], done?: string) => void;
}) {
  const move = (i: number, by: number) => {
    const list = [...claims];
    const [c] = list.splice(i, 1);
    list.splice(i + by, 0, c!);
    onSave(list);
  };
  return (
    <Card className="claim-queue">
      <div className="row between">
        <h3>📋 Queued claims</h3>
        <span className="tiny faint">{claims.length > 0 ? `${claims.length} of ${MAX_WAIVER_CLAIMS}` : ''}</span>
      </div>
      {claims.length === 0 ? (
        <p className="small muted">
          Not your turn? Tap <ListPlus size={14} style={{ verticalAlign: '-2px' }} /> on a player to queue “add X, drop Y” with backups. It runs the
          moment your turn starts.
        </p>
      ) : (
        <>
          <ol className="claim-list">
            {claims.map((c, i) => (
              <li key={c.id} className="claim-row">
                <span className="claim-rank">{i + 1}</span>
                <Headshot player={c.add} size={34} />
                <span className="claim-text">
                  <strong>
                    <PosBadge position={c.add.position} /> {c.add.name}
                  </strong>
                  <span className="tiny faint ellipsis">{c.drop ? `Drop ${c.drop.name}` : 'No drop'}</span>
                </span>
                <span className="row" style={{ gap: 0 }}>
                  <button className="icon-btn" aria-label={`Move ${c.add.name} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={16} />
                  </button>
                  <button className="icon-btn" aria-label={`Move ${c.add.name} down`} disabled={busy || i === claims.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={`Remove ${c.add.name}`}
                    disabled={busy}
                    onClick={() => onSave(claims.filter((x) => x.id !== c.id), `${c.add.name} removed from your queue`)}
                  >
                    <X size={16} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <p className="tiny faint">Tried top to bottom when your turn starts: the first one that works is your move, and the rest are cleared.</p>
        </>
      )}
    </Card>
  );
}

/** Sleeper's most added (or dropped) players in the last 24 hours, league-wide on Sleeper. */
function Trending({
  leagueId,
  teamName,
  onPlayer,
}: {
  leagueId: string;
  teamName: (id: number) => string;
  onPlayer: (p: PlayerInfo) => void;
}) {
  const trending = useApi<TrendingResponse>(`/leagues/${leagueId}/trending`);
  const [kind, setKind] = useState<'adds' | 'drops'>('adds');
  const list = trending.data?.[kind] ?? [];
  if (trending.error || (trending.data && trending.data.adds.length === 0 && trending.data.drops.length === 0)) return null;
  return (
    <section className="stack-sm">
      <div className="row between">
        <h3>{kind === 'adds' ? '🔥 Trending adds' : '📉 Trending drops'}</h3>
        <Segmented
          label="Trending"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'adds', label: 'Adds' },
            { value: 'drops', label: 'Drops' },
          ]}
        />
      </div>
      <div className="trend-strip" aria-label={kind === 'adds' ? 'Most added on Sleeper today' : 'Most dropped on Sleeper today'}>
        {list.map((t, i) => (
          <button key={t.player.id} type="button" className="trend-card" onClick={() => onPlayer(t.player)}>
            <span className="trend-rank">{i + 1}</span>
            <Headshot player={t.player} size={46} />
            <strong className="ellipsis">{t.player.name}</strong>
            <span className="row" style={{ gap: 6 }}>
              <PosBadge position={t.player.position} />
              <span className={kind === 'adds' ? 'trend-up' : 'trend-down'}>
                {kind === 'adds' ? '+' : '−'}
                {fmtCount(t.count)}
              </span>
            </span>
            <span className="tiny faint ellipsis">{t.teamId != null ? teamName(t.teamId) : 'Available'}</span>
          </button>
        ))}
      </div>
      <p className="tiny faint">Moves across all Sleeper leagues in the last 24 hours.</p>
    </section>
  );
}
