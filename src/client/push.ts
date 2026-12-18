/** Phone alerts in the browser: the service worker and the push subscription. */
import { api } from './api';
import type { PushStatus } from '../shared/alerts';

export type PushSupport =
  | 'ok'
  /** iPhone/iPad Safari: alerts work once Mona Lisa is on the Home Screen. */
  | 'ios-home-screen'
  | 'unsupported';

const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function pushSupport(): PushSupport {
  const capable = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIos() && !isStandalone()) return 'ios-home-screen';
  return capable ? 'ok' : 'unsupported';
}

export function notificationsBlocked(): boolean {
  return 'Notification' in window && Notification.permission === 'denied';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

/** This device's push address, if alerts are on here. */
export async function currentEndpoint(): Promise<string | null> {
  if (pushSupport() !== 'ok') return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  return sub?.endpoint ?? null;
}

export async function loadPushStatus(): Promise<PushStatus> {
  const endpoint = await currentEndpoint().catch(() => null);
  return api<PushStatus>(`/push${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''}`);
}

/** Ask for permission and turn alerts on for this device. */
export async function enablePush(publicKey: string): Promise<PushStatus> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked for Mona Lisa. Turn them on in your phone’s Settings, then try again.'
        : 'Alerts stay off until you tap Allow.',
    );
  }
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with other keys can't receive our alerts.
  if (sub && sub.options.applicationServerKey) {
    const current = new Uint8Array(sub.options.applicationServerKey);
    const wanted = keyBytes(publicKey);
    if (current.length !== wanted.length || current.some((b, i) => b !== wanted[i])) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  return api<PushStatus>('/push/subscribe', { body: { endpoint: json.endpoint, keys: json.keys } });
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}

/** Keep the service worker current on devices that already have alerts on. */
export function refreshServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return;
  navigator.serviceWorker.getRegistration('/').then((reg) => reg?.update()).catch(() => {});
}
