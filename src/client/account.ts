import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import type { AccountView } from '../shared/types';

/**
 * Who this browser is signed in as (GET /api/account), shared by every screen: the account, its
 * teams, and teams signed in to by team PIN that could join it.
 */
let current: AccountView | null = null;
let inflight: Promise<AccountView> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAccountView(view: AccountView) {
  current = view;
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
    if (!current) void refreshAccount().catch(() => {});
  }, []);
  return { view, account: view?.account ?? null, loading: view == null, reload: refreshAccount };
}

/** Sign this browser out of the account and every team on it. */
export async function signOutAccount() {
  await api('/account/logout', { body: {} });
  setAccountView({ account: null, teams: [], deviceTeams: [], sms: current?.sms ?? false });
}
