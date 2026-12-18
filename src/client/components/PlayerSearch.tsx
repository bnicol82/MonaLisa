import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Medal, Search } from 'lucide-react';
import { api } from '../api';
import { PlayerRow } from './PlayerRow';
import { Empty, Loading, Segmented } from './ui';
import type { SearchPlayer } from '../../shared/types';
import { POSITIONS } from '../../shared/rules';

export type { SearchPlayer };

/** Debounced player search against the league's player pool, with projections. */
export function PlayerSearch({
  leagueId,
  availableOnly,
  refreshKey,
  action,
  ownerName,
  onPlayer,
}: {
  leagueId: string;
  availableOnly: boolean;
  refreshKey?: unknown;
  action: (p: SearchPlayer) => ReactNode;
  ownerName?: (teamId: number) => string;
  onPlayer?: (p: SearchPlayer) => void;
}) {
  const [q, setQ] = useState('');
  const [pos, setPos] = useState('');
  const [sort, setSort] = useState<'proj' | 'rank' | 'seed' | 'games'>('proj');
  const [playoffs, setPlayoffs] = useState(false);
  const [players, setPlayers] = useState<SearchPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastRefresh = useRef(refreshKey);

  useEffect(() => {
    // After a pick or pickup the old list is stale: hide it so nobody taps a taken player.
    const refreshed = lastRefresh.current !== refreshKey;
    if (refreshed) {
      lastRefresh.current = refreshKey;
      setPlayers(null);
    }
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ limit: '60', sort });
      if (q.trim()) params.set('q', q.trim());
      if (pos) params.set('pos', pos);
      if (availableOnly) params.set('available', '1');
      if (playoffs) params.set('playoffs', '1');
      api<{ players: SearchPlayer[] }>(`/leagues/${leagueId}/players?${params}`)
        .then((r) => {
          setPlayers(r.players);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, refreshed ? 0 : 200); // debounce typing, not refreshes
    return () => window.clearTimeout(handle);
  }, [q, pos, sort, playoffs, availableOnly, leagueId, refreshKey]);

  const hasProj = players?.some((p) => p.proj != null) ?? false;
  const hasGames = players?.some((p) => p.games != null) ?? false;

  return (
    <div className="stack-sm">
      <div className="search-box">
        <Search size={18} />
        <input placeholder="Search players or an NFL team (KC)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" />
      </div>
      <div className="row between wrap">
        <div className="chips" role="group" aria-label="Position">
          {['', ...POSITIONS].map((p) => (
            <button key={p || 'all'} type="button" className={`chip ${pos === p ? 'chip-on' : ''}`} onClick={() => setPos(p)}>
              {p || 'All'}
            </button>
          ))}
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className={`chip chip-playoff ${playoffs ? 'chip-on' : ''}`}
            aria-pressed={playoffs}
            onClick={() => setPlayoffs((v) => !v)}
          >
            <Medal size={14} /> Playoff teams
          </button>
          <Segmented
            label="Sort"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'proj', label: 'Projected' },
              { value: 'rank', label: 'Rank' },
              { value: 'seed', label: 'Seed' },
              { value: 'games', label: 'Games' },
            ]}
          />
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {players == null ? (
        <Loading label="Scouting players…" />
      ) : players.length === 0 ? (
        <Empty emoji="🔍" title="No players match">
          {playoffs ? 'Only players on teams in playoff position are shown.' : null}
        </Empty>
      ) : (
        <div>
          {players.map((p) => (
            <PlayerRow
              key={p.id}
              player={p}
              onClick={onPlayer ? () => onPlayer(p) : undefined}
              extraMeta={p.teamId != null && ownerName ? <span className="tag tag-owner">{ownerName(p.teamId)}</span> : null}
              stats={[
                ...(hasProj ? [{ label: 'proj', value: p.proj, kind: 'proj' as const }] : []),
                ...(hasGames ? [{ label: 'games', value: p.games, kind: 'games' as const }] : []),
              ]}
              trailing={action(p)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
