import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { PlayerLabel } from './ui';
import type { PlayerInfo } from '../../shared/types';
import { POSITIONS } from '../../shared/rules';

export type SearchPlayer = PlayerInfo & { teamId: number | null };

/** Debounced player search against the league's player pool. */
export function PlayerSearch({
  leagueId,
  availableOnly,
  refreshKey,
  action,
  ownerName,
}: {
  leagueId: string;
  availableOnly: boolean;
  refreshKey?: unknown;
  action: (p: SearchPlayer) => ReactNode;
  ownerName?: (teamId: number) => string;
}) {
  const [q, setQ] = useState('');
  const [pos, setPos] = useState('');
  const [players, setPlayers] = useState<SearchPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastRefresh = useRef(refreshKey);

  useEffect(() => {
    // After a pick or pickup the old list is stale: hide it so nobody clicks a taken player.
    if (lastRefresh.current !== refreshKey) {
      lastRefresh.current = refreshKey;
      setPlayers(null);
    }
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ limit: '60' });
      if (q.trim()) params.set('q', q.trim());
      if (pos) params.set('pos', pos);
      if (availableOnly) params.set('available', '1');
      api<{ players: SearchPlayer[] }>(`/leagues/${leagueId}/players?${params}`)
        .then((r) => {
          setPlayers(r.players);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [q, pos, availableOnly, leagueId, refreshKey]);

  return (
    <div className="stack-sm">
      <div className="row wrap">
        <input className="grow" placeholder="Search players or NFL team (e.g. KC)" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips" role="group" aria-label="Position">
          {['', ...POSITIONS].map((p) => (
            <button key={p || 'all'} type="button" className={`chip ${pos === p ? 'chip-on' : ''}`} onClick={() => setPos(p)}>
              {p || 'All'}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {players == null ? (
        <p className="muted">Loading players…</p>
      ) : players.length === 0 ? (
        <p className="muted">No players match.</p>
      ) : (
        <ul className="player-results">
          {players.map((p) => (
            <li key={p.id} className="slot-row">
              <span className="grow">
                <PlayerLabel player={p} />
              </span>
              {p.teamId != null && ownerName ? <span className="muted small">{ownerName(p.teamId)}</span> : null}
              {action(p)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
