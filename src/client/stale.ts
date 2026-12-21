/**
 * After a deploy, a phone that still has the old version open can ask for a screen's file that no
 * longer exists. Instead of crashing, reload once onto the new version.
 */
import { lazy, type ComponentType } from 'react';

const KEY = 'monalisa:reloaded-for-update';

/** Reload for a new version, at most once a minute (so a real outage can't loop). */
export function reloadForUpdate(): boolean {
  const last = Number(sessionStorage.getItem(KEY) ?? 0);
  if (Date.now() - last < 60_000) return false;
  sessionStorage.setItem(KEY, String(Date.now()));
  window.location.reload();
  return true;
}

/** Like React.lazy, but a screen that fails to load reloads the app onto the latest version. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch((err: unknown) => {
      if (reloadForUpdate()) return new Promise<{ default: T }>(() => {}); // the page is reloading
      throw err;
    }),
  );
}

/** Vite's own signal that a preloaded file failed. */
export function watchForStaleApp(): void {
  window.addEventListener('vite:preloadError', (e) => {
    if (reloadForUpdate()) e.preventDefault();
  });
}
