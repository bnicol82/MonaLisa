import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import type { AccountView } from '../shared/types';

/**
 * Who this browser is signed in as (GET /api/account), shared by every screen: the account, its
 * teams, and teams signed in to by team PIN that could join it.
 */
const CACHE = 'monalisa:account';

/**
 * The last answer is kept in localStorage so the app opens straight onto the signed-in screens
 * instead of flashing the sign-in form while /api/account loads. It is checked again at once.
 * Signing out replaces it with the signed-out answer.
 */
function cached(): AccountView | null {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as AccountView | null;
    return v && typeof v === 'object' && Array.isArray(v.teams) && Array.isArray(v.deviceTeams) ? v : null;
  } catch {
    return null;
  }
}

function cache(view: AccountView) {
  try {
    localStorage.setItem(CACHE, JSON.stringify(view));
  } catch {
    // Not remembered; the next visit just waits for the server.
  }
}

let current: AccountView | null = cached();
/** True once this page has heard from the server (the cached copy doesn't count). */
let fresh = false;
let inflight: Promise<AccountView> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAccountView(view: AccountView) {
  current = view;
  fresh = true;
  cache(view);
  listeners.forEach((l) => l());
}

export function refreshAccount(): Promise<AccountView> {
  inflight ??= api<AccountView>('/account')
    .then((view) => {
      setAccountView(view);
      return view;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useAccount() {
  const view = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!fresh) void refreshAccount().catch(() => {});
  }, []);
  return { view, account: view?.account ?? null, loading: view == null, reload: refreshAccount };
}

// Ask as soon as the app loads, before any screen mounts.
if (typeof window !== 'undefined') void refreshAccount().catch(() => {});

/** Sign this browser out of the account and every team on it. */
export async function signOutAccount() {
  await api('/account/logout', { body: {} });
  setAccountView({ account: null, teams: [], deviceTeams: [], sms: current?.sms ?? false });
}
