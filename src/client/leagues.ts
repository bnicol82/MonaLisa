import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from './hooks';
import { useAccount } from './account';
import type { TeamSummary } from '../shared/types';

/**
 * The leagues this device has opened, kept in localStorage so they stay listed (with a
 * Sign in button) after signing out, next to the leagues the browser is signed in to.
 */
const KEY = 'monalisa:leagues';
const SLEEPER_KEY = 'monalisa:sleeper-username';
const CHANGED = 'monalisa:leagues-changed';

export interface KnownLeague {
  id: string;
  name: string;
  seenAt: number;
}

export function knownLeagues(): KnownLeague[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (l): l is KnownLeague => typeof l?.id === 'string' && typeof l?.name === 'string' && typeof l?.seenAt === 'number',
    );
  } catch {
    return [];
  }
}

function save(list: KnownLeague[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 20)));
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    // Private mode or storage full: the list just won't be remembered.
  }
}

export function rememberLeague(id: string, name: string) {
  save([{ id, name, seenAt: Date.now() }, ...knownLeagues().filter((l) => l.id !== id)]);
}

export function forgetLeague(id: string) {
  save(knownLeagues().filter((l) => l.id !== id));
}

export function savedSleeperName(): string {
  try {
    return localStorage.getItem(SLEEPER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveSleeperName(name: string) {
  try {
    localStorage.setItem(SLEEPER_KEY, name);
  } catch {
    // Not remembered; harmless.
  }
}

export interface MyLeague {
  id: string;
  name: string;
  /** The team this browser is signed in as, or null if it isn't signed in to the league. */
  team: TeamSummary | null;
  season: number | null;
  startWeek: number | null;
  seenAt: number;
}

interface MineResponse {
  leagues: { id: string; name: string; season: number; startWeek: number; team: TeamSummary | null }[];
}

const MINE_KEY = 'monalisa:leagues-mine';

/** The last /leagues/mine answer, shown while the new one loads so the home screen opens filled in. */
function cachedMine(): MineResponse | null {
  try {
    const v = JSON.parse(localStorage.getItem(MINE_KEY) ?? 'null') as MineResponse | null;
    return v && Array.isArray(v.leagues) ? v : null;
  } catch {
    return null;
  }
}

/** Signed-in leagues plus the ones this device has opened, most recently opened first. */
export function useMyLeagues() {
  const mine = useApi<MineResponse>('/leagues/mine');
  const [stale] = useState(cachedMine);
  useEffect(() => {
    if (!mine.data) return;
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify(mine.data));
    } catch {
      // Not remembered; harmless.
    }
  }, [mine.data]);
  const mineData = mine.data ?? (mine.loading ? stale : null);
  const [known, setKnown] = useState(knownLeagues);
  // Signing in or out of the account (or adding teams to it) changes the list.
  const { view } = useAccount();
  const accountKey = view ? `${view.account?.id ?? ''}:${view.teams.map((t) => t.team.id).join(',')}` : null;
  const firstKey = useRef(accountKey);
  useEffect(() => {
    if (accountKey == null || accountKey === firstKey.current) return;
    const first = firstKey.current == null;
    firstKey.current = accountKey;
    if (!first) void mine.reload();
  }, [accountKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const refresh = () => setKnown(knownLeagues());
    window.addEventListener(CHANGED, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(CHANGED, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const leagues = useMemo(() => {
    const byId = new Map<string, MyLeague>();
    for (const k of known) byId.set(k.id, { id: k.id, name: k.name, team: null, season: null, startWeek: null, seenAt: k.seenAt });
    for (const l of mineData?.leagues ?? []) {
      const seen = byId.get(l.id)?.seenAt ?? 0;
      byId.set(l.id, { id: l.id, name: l.name, team: l.team, season: l.season, startWeek: l.startWeek, seenAt: seen });
    }
    return [...byId.values()].sort((a, b) => b.seenAt - a.seenAt || a.name.localeCompare(b.name));
  }, [known, mineData]);

  return { leagues, loading: mine.loading && known.length === 0 && !stale, reload: mine.reload };
}
