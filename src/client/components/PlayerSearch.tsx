import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, HeartPulse, Search, Star } from 'lucide-react';
import { api } from '../api';
import { PlayerRow } from './PlayerRow';
import { Empty, Loading } from './ui';
import type { PlayerSort, PlayoffFilter, SearchPlayer } from '../../shared/types';
import { CONFERENCES, NFL_TEAMS, type Conference, type NflTeamInfo } from '../../shared/nfl';
import { POSITIONS } from '../../shared/rules';

export type { SearchPlayer };

const TEAMS_BY_CONF = Object.fromEntries(
  CONFERENCES.map((c) => [c, Object.values(NFL_TEAMS).filter((t) => t.conference === c).sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name))]),
) as Record<Conference, NflTeamInfo[]>;

/** What the player list is filtered and sorted by (the draft room, the mock draft and the Players tab). */
export interface PlayerFilters {
  q: string;
  pos: string;
  sort: PlayerSort;
  asc: boolean;
  /** An NFL team, or AFC / NFC. */
  nfl: string;
  status: PlayoffFilter;
  healthy: boolean;
  queueOnly: boolean;
}

export const NO_FILTERS: PlayerFilters = { q: '', pos: '', sort: 'total', asc: false, nfl: '', status: '', healthy: false, queueOnly: false };

/** Any filter beyond the search box and position chips. */
export const hasExtraFilters = (f: PlayerFilters) => f.nfl !== '' || f.status !== '' || f.healthy || f.queueOnly;

/** Search box, position chips, NFL team, playoff status, healthy only, my queue, and the sort. */
export function PlayerFilterBar({
  f,
  set,
  queueCount,
}: {
  f: PlayerFilters;
  set: (patch: Partial<PlayerFilters>) => void;
  /** How many are on my queue; left out where there's no queue. */
  queueCount?: number;
}) {
  return (
    <>
      <div className="search-box">
        <Search size={18} />
        <input placeholder="Search players or an NFL team (KC)" value={f.q} onChange={(e) => set({ q: e.target.value })} aria-label="Search players" />
      </div>
      <div className="chips" role="group" aria-label="Position">
        {['', ...POSITIONS].map((p) => (
          <button key={p || 'all'} type="button" className={`chip ${f.pos === p ? 'chip-on' : ''}`} onClick={() => set({ pos: p })}>
            {p || 'All'}
          </button>
        ))}
      </div>
      <div className="filter-row">
        <select aria-label="NFL team" value={f.nfl} onChange={(e) => set({ nfl: e.target.value })} className={f.nfl ? 'on' : ''}>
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
        <select aria-label="Playoff status" value={f.status} onChange={(e) => set({ status: e.target.value as PlayoffFilter })} className={f.status ? 'on' : ''}>
          <option value="">Any status</option>
          <option value="playoffs">🏅 Playoff teams</option>
          <option value="clinched">Clinched a spot</option>
          <option value="in">In a playoff spot</option>
          <option value="hunt">In the hunt</option>
          <option value="out">Eliminated</option>
        </select>
      </div>
      <div className="filter-row">
        <button type="button" className={`chip ${f.healthy ? 'chip-on' : ''}`} aria-pressed={f.healthy} onClick={() => set({ healthy: !f.healthy })}>
          <HeartPulse size={14} /> Healthy only
        </button>
        {queueCount != null && (
          <button type="button" className={`chip ${f.queueOnly ? 'chip-on' : ''}`} aria-pressed={f.queueOnly} onClick={() => set({ queueOnly: !f.queueOnly })}>
            <Star size={14} /> My queue{queueCount ? ` ${queueCount}` : ''}
          </button>
        )}
        <span className="grow" />
        <label className="sort-pick">
          <span className="tiny muted">Sort</span>
          <select aria-label="Sort by" value={f.sort} onChange={(e) => set({ sort: e.target.value as PlayerSort })}>
            <option value="total">Total projected</option>
            <option value="rank">Rank</option>
            <option value="seed">Seed</option>
            <option value="games">Games left</option>
          </select>
        </label>
        <button
          type="button"
          className="icon-btn sort-dir"
          aria-label={f.asc ? 'Lowest first (tap for highest first)' : 'Highest first (tap for lowest first)'}
          title={f.asc ? 'Lowest first' : 'Highest first'}
          onClick={() => set({ asc: !f.asc })}
        >
          {f.asc ? <ArrowUpNarrowWide size={18} /> : <ArrowDownWideNarrow size={18} />}
        </button>
      </div>
      {hasExtraFilters(f) && (
        <button type="button" className="link-btn tiny" onClick={() => set({ nfl: '', status: '', healthy: false, queueOnly: false })} style={{ alignSelf: 'flex-start' }}>
          Clear filters
        </button>
      )}
    </>
  );
}

/** "No players match", with a hint. */
export function NoPlayersMatch({ f, queueEmpty }: { f: PlayerFilters; queueEmpty: boolean }) {
  return (
    <Empty emoji="🔍" title="No players match">
      {f.queueOnly && queueEmpty ? 'Your queue is empty: tap ☆ on a player to add him.' : hasExtraFilters(f) ? 'Try clearing a filter.' : null}
    </Empty>
  );
}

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
  const [f, setF] = useState<PlayerFilters>(NO_FILTERS);
  const set = (patch: Partial<PlayerFilters>) => setF((cur) => ({ ...cur, ...patch }));
  const [players, setPlayers] = useState<SearchPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastRefresh = useRef(refreshKey);
  const onlyQueue = f.queueOnly && queueIds != null;
  const queueKey = onlyQueue ? queueIds.join(',') : '';

  useEffect(() => {
    // After a pick or pickup the old list is stale: hide it so nobody taps a taken player.
    const refreshed = lastRefresh.current !== refreshKey;
    if (refreshed) {
      lastRefresh.current = refreshKey;
      setPlayers(null);
    }
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ limit: '60', sort: f.sort });
      if (f.asc) params.set('dir', 'asc');
      if (f.q.trim()) params.set('q', f.q.trim());
      if (f.pos) params.set('pos', f.pos);
      if (availableOnly) params.set('available', '1');
      if (f.nfl) params.set('nfl', f.nfl);
      if (f.status) params.set('status', f.status);
      if (f.healthy) params.set('healthy', '1');
      if (onlyQueue) params.set('ids', queueKey);
      api<{ players: SearchPlayer[] }>(`/leagues/${leagueId}/players?${params}`)
        .then((r) => {
          setPlayers(r.players);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, refreshed ? 0 : 200); // debounce typing, not refreshes
    return () => window.clearTimeout(handle);
  }, [f, onlyQueue, queueKey, availableOnly, leagueId, refreshKey]);

  const hasProj = players?.some((p) => p.proj != null) ?? false;
  const hasGames = players?.some((p) => p.games != null) ?? false;
  // Total projected (per game × games left) is the number to draft by; next week's projection
  // shows only when the NFL schedule can't be loaded and there's no total.
  const hasTotal = players?.some((p) => p.total != null) ?? false;

  return (
    <div className="stack-sm">
      <PlayerFilterBar f={f} set={set} queueCount={queueIds?.length} />
      {error && <p className="error">{error}</p>}
      {players == null ? (
        <Loading label="Scouting players…" />
      ) : players.length === 0 ? (
        <NoPlayersMatch f={f} queueEmpty={(queueIds?.length ?? 0) === 0} />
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
