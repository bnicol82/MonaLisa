import { useState } from 'react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, PlayerLabel } from '../components/ui';
import { PlayerSearch, type SearchPlayer } from '../components/PlayerSearch';
import type { TeamDetail } from '../../shared/types';

export function PlayersPage() {
  const { league } = useLeague();
  const [availableOnly, setAvailableOnly] = useState(true);
  const [pending, setPending] = useState<SearchPlayer | null>(null);
  const [dropId, setDropId] = useState('');
  const [refresh, setRefresh] = useState(0);
  const mine = useApi<TeamDetail>(league.myTeamId != null ? `/leagues/${league.id}/teams/${league.myTeamId}` : null);
  const action = useAction();
  const teamName = (id: number) => league.teams.find((t) => t.id === id)?.name ?? '';

  const faOpen = league.draftStatus === 'complete' && (league.allowFreeAgency || league.isCommissioner);
  const roster = mine.data?.roster ?? [];
  const full = roster.length >= league.rosterSize;

  const add = (player: SearchPlayer, drop: string | null) =>
    action.run(async () => {
      await api(`/leagues/${league.id}/transactions`, {
        body: { teamId: league.myTeamId, addPlayerId: player.id, dropPlayerId: drop },
      });
      setPending(null);
      setDropId('');
      setRefresh((n) => n + 1);
      await mine.reload();
    });

  let note: string | null = null;
  if (league.myTeamId == null) note = 'Sign in to your team to pick up players.';
  else if (league.draftStatus !== 'complete') note = 'Free agency opens once the draft is complete.';
  else if (!league.allowFreeAgency && !league.isCommissioner) note = 'Free agency is turned off in this league.';

  return (
    <div className="stack">
      {note && <div className="callout">{note}</div>}
      {pending && (
        <Card title={`Add ${pending.name}`}>
          {full ? (
            <div className="stack-sm">
              <p>Your roster is full ({league.rosterSize}). Choose a player to drop:</p>
              <select value={dropId} onChange={(e) => setDropId(e.target.value)}>
                <option value="">Choose…</option>
                {roster.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.position} · {p.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p>
              Add <PlayerLabel player={pending} /> to your roster?
            </p>
          )}
          <ErrorNote error={action.error} />
          <div className="row end">
            <button className="btn btn-link" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button className="btn btn-gold" disabled={action.busy || (full && !dropId)} onClick={() => void add(pending, full ? dropId : null)}>
              {full ? 'Add & drop' : 'Add player'}
            </button>
          </div>
        </Card>
      )}
      <Card
        title="Players"
        actions={
          <label className="toggle">
            <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} />
            Available only
          </label>
        }
      >
        <PlayerSearch
          leagueId={league.id}
          availableOnly={availableOnly}
          refreshKey={refresh}
          ownerName={teamName}
          action={(p) =>
            p.teamId == null && faOpen && league.myTeamId != null ? (
              <button
                className="btn btn-small"
                onClick={() => {
                  setPending(p);
                  setDropId('');
                  action.setError(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Add
              </button>
            ) : null
          }
        />
      </Card>
    </div>
  );
}
