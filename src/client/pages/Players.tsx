import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, PosBadge, Segmented } from '../components/ui';
import { PlayerSearch, type SearchPlayer } from '../components/PlayerSearch';
import { PlayerSheet } from '../components/PlayerSheet';
import { Headshot, PlayerRow } from '../components/PlayerRow';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import type { PlayerInfo, TeamDetail, TrendingResponse, WaiverState } from '../../shared/types';
import { WaiverCard } from '../components/Waivers';
import { canMovePlayers } from '../waivers';
import { celebrate } from '../fun';
import { sounds } from '../sound';
import { fmtCount } from '../format';

export function PlayersPage() {
  const { league, reload } = useLeague();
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

  const startAdd = (p: PlayerInfo) => {
    setSheetPlayer(null);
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
      <Trending leagueId={league.id} teamName={teamName} onPlayer={setSheetPlayer} />
      <Card>
        <PlayerSearch
          leagueId={league.id}
          availableOnly={filter === 'available'}
          refreshKey={refresh}
          ownerName={teamName}
          onPlayer={(p) => setSheetPlayer(p)}
          action={(p: SearchPlayer) =>
            p.teamId == null && faOpen ? (
              <button className="icon-btn" aria-label={`Add ${p.name}`} onClick={() => startAdd(p)} style={{ color: 'var(--mint)' }}>
                <Plus size={20} />
              </button>
            ) : null
          }
        />
      </Card>

      <PlayerSheet
        league={league}
        player={sheetPlayer}
        onClose={() => setSheetPlayer(null)}
        actions={(d) =>
          d.teamId == null && faOpen ? (
            <button className="btn btn-gold" onClick={() => startAdd(d.player)}>
              <Plus size={18} /> Add {d.player.name}
            </button>
          ) : null
        }
      />

      <Sheet open={pending != null} onClose={() => setPending(null)} title={pending ? `Add ${pending.name}` : ''}>
        {pending && (
          <div className="stack">
            <PlayerRow player={pending} />
            {league.isCommissioner && addTargets.length > 1 && (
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
              <button className="btn btn-gold" disabled={action.busy || (full && !dropId)} onClick={() => void add(pending, full ? dropId : null)}>
                {full ? (dropId ? `Add & drop ${roster.find((p) => p.id === dropId)?.name ?? ''}` : 'Choose a drop') : 'Add player'}
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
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
