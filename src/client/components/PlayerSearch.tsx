import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, HeartPulse, Search, Star } from 'lucide-react';
import { api } from '../api';
import { PlayerRow } from './PlayerRow';
import { Empty, Loading } from './ui';
import type { PlayerSort, PlayoffFilter, SearchPlayer } from '../../shared/types';
import { CONFERENCES, NFL_TEAMS } from '../../shared/nfl';
import { POSITIONS } from '../../shared/rules';

export type { SearchPlayer };

const TEAMS_BY_CONF = Object.fromEntries(
  CONFERENCES.map((c) => [c, Object.values(NFL_TEAMS).filter((t) => t.conference === c).sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name))]),
) as Record<(typeof CONFERENCES)[number], (typeof NFL_TEAMS)[string][]>;

/** Debounced player search against the league's player pool, with projections. */
export function PlayerSearch({
  leagueId,
  availableOnly,
  refreshKey,
  action,
  ownerName,
  onPlayer,
  queueIds,
}: {
  leagueId: string;
  availableOnly: boolean;
  refreshKey?: unknown;
  action: (p: SearchPlayer) => ReactNode;
  ownerName?: (teamId: number) => string;
  onPlayer?: (p: SearchPlayer) => void;
  /** The manager's draft queue, for the "⭐ My queue" filter (left out where there's no queue). */
  queueIds?: string[];
}) {
  const [q, setQ] = useState('');
  const [pos, setPos] = useState('');
  const [sort, setSort] = useState<PlayerSort>('total');
  const [asc, setAsc] = useState(false);
  const [nfl, setNfl] = useState('');
  const [status, setStatus] = useState<PlayoffFilter>('');
  const [healthy, setHealthy] = useState(false);
  const [queueOnly, setQueueOnly] = useState(false);
  const [players, setPlayers] = useState<SearchPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastRefresh = useRef(refreshKey);
  const onlyQueue = queueOnly && queueIds != null;
  const queueKey = onlyQueue ? queueIds.join(',') : '';

  useEffect(() => {
    // After a pick or pickup the old list is stale: hide it so nobody taps a taken player.
    const refreshed = lastRefresh.current !== refreshKey;
    if (refreshed) {
      lastRefresh.current = refreshKey;
      setPlayers(null);
    }
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ limit: '60', sort });
      if (asc) params.set('dir', 'asc');
      if (q.trim()) params.set('q', q.trim());
      if (pos) params.set('pos', pos);
      if (availableOnly) params.set('available', '1');
      if (nfl) params.set('nfl', nfl);
      if (status) params.set('status', status);
      if (healthy) params.set('healthy', '1');
      if (onlyQueue) params.set('ids', queueKey);
      api<{ players: SearchPlayer[] }>(`/leagues/${leagueId}/players?${params}`)
        .then((r) => {
          setPlayers(r.players);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, refreshed ? 0 : 200); // debounce typing, not refreshes
    return () => window.clearTimeout(handle);
  }, [q, pos, sort, asc, nfl, status, healthy, onlyQueue, queueKey, availableOnly, leagueId, refreshKey]);

  const filtered = nfl !== '' || status !== '' || healthy || onlyQueue;
  const clear = () => {
    setNfl('');
    setStatus('');
    setHealthy(false);
    setQueueOnly(false);
  };

  const hasProj = players?.some((p) => p.proj != null) ?? false;
  const hasGames = players?.some((p) => p.games != null) ?? false;
  // Total projected (per game × games left) is the number to draft by; next week's projection
  // shows only when the NFL schedule can't be loaded and there's no total.
  const hasTotal = players?.some((p) => p.total != null) ?? false;

  return (
    <div className="stack-sm">
      <div className="search-box">
        <Search size={18} />
        <input placeholder="Search players or an NFL team (KC)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" />
      </div>
      <div className="chips" role="group" aria-label="Position">
        {['', ...POSITIONS].map((p) => (
          <button key={p || 'all'} type="button" className={`chip ${pos === p ? 'chip-on' : ''}`} onClick={() => setPos(p)}>
            {p || 'All'}
          </button>
        ))}
      </div>
      <div className="filter-row">
        <select aria-label="NFL team" value={nfl} onChange={(e) => setNfl(e.target.value)} className={nfl ? 'on' : ''}>
          <option value="">All NFL teams</option>
          <option value="AFC">AFC</option>
          <option value="NFC">NFC</option>
          {CONFERENCES.map((c) => (
            <optgroup key={c} label={c}>
              {TEAMS_BY_CONF[c].map((t) => (
                <option key={t.abbr} value={t.abbr}>
                  {t.city} {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select aria-label="Playoff status" value={status} onChange={(e) => setStatus(e.target.value as PlayoffFilter)} className={status ? 'on' : ''}>
          <option value="">Any status</option>
          <option value="playoffs">🏅 Playoff teams</option>
          <option value="clinched">Clinched a spot</option>
          <option value="in">In a playoff spot</option>
          <option value="hunt">In the hunt</option>
          <option value="out">Eliminated</option>
        </select>
      </div>
      <div className="filter-row">
        <button type="button" className={`chip ${healthy ? 'chip-on' : ''}`} aria-pressed={healthy} onClick={() => setHealthy((v) => !v)}>
          <HeartPulse size={14} /> Healthy only
        </button>
        {queueIds && (
          <button type="button" className={`chip ${queueOnly ? 'chip-on' : ''}`} aria-pressed={queueOnly} onClick={() => setQueueOnly((v) => !v)}>
            <Star size={14} /> My queue{queueIds.length ? ` ${queueIds.length}` : ''}
          </button>
        )}
        <span className="grow" />
        <label className="sort-pick">
          <span className="tiny muted">Sort</span>
          <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as PlayerSort)}>
            <option value="total">Total projected</option>
            <option value="rank">Rank</option>
            <option value="seed">Seed</option>
            <option value="games">Games left</option>
          </select>
        </label>
        <button
          type="button"
          className="icon-btn sort-dir"
          aria-label={asc ? 'Lowest first (tap for highest first)' : 'Highest first (tap for lowest first)'}
          title={asc ? 'Lowest first' : 'Highest first'}
          onClick={() => setAsc((v) => !v)}
        >
          {asc ? <ArrowUpNarrowWide size={18} /> : <ArrowDownWideNarrow size={18} />}
        </button>
      </div>
      {filtered && (
        <button type="button" className="link-btn tiny" onClick={clear} style={{ alignSelf: 'flex-start' }}>
          Clear filters
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {players == null ? (
        <Loading label="Scouting players…" />
      ) : players.length === 0 ? (
        <Empty emoji="🔍" title="No players match">
          {onlyQueue && queueIds.length === 0 ? 'Your queue is empty: tap ☆ on a player to add him.' : filtered ? 'Try clearing a filter.' : null}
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
                ...(hasTotal
                  ? [{ label: 'total proj', value: p.total ?? null, kind: 'proj' as const }]
                  : hasProj
                    ? [{ label: 'proj', value: p.proj, kind: 'proj' as const }]
                    : []),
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
