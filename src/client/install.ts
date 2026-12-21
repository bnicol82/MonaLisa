/**
 * "Add to Home Screen": Android (Chrome, Edge, Samsung Internet) offers a real install prompt,
 * which we catch and show from our own button. iPhone and iPad have no prompt, so the button
 * shows the Share → Add to Home Screen steps instead.
 */
import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const EVENT = 'ml-install-change';
const changed = () => window.dispatchEvent(new Event(EVENT));

export type InstallPlatform = 'ios' | 'android' | 'desktop';

export const isIos = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function installPlatform(): InstallPlatform {
  if (isIos()) return 'ios';
  if (/Android/i.test(navigator.userAgent)) return 'android';
  return 'desktop';
}

/** iPhone browser that isn't Safari (Chrome, Firefox, Edge on iOS): the Share button is in a different place. */
export const iosOtherBrowser = () => /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);

/** Catch the browser's install prompt early (it fires once, soon after load). */
export function listenForInstall(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    localStorage.setItem('monalisa:installed', '1');
    changed();
  });
  // The service worker (phone alerts) is ready ahead of time; some browsers want one to install.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}));
  }
}

export function useInstall() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return {
    /** Opened from the Home Screen already. */
    installed: isStandalone(),
    platform: installPlatform(),
    /** The browser's own install prompt is ready. */
    canPrompt: deferred != null,
    /** Show the browser's prompt. Returns false when there is none (show the steps instead). */
    prompt: async (): Promise<boolean> => {
      if (!deferred) return false;
      const e = deferred;
      deferred = null;
      changed();
      await e.prompt();
      await e.userChoice.catch(() => null);
      return true;
    },
  };
}
