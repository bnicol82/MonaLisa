/** Phone alerts (web push): the kinds a manager can turn on and off. */
export const ALERT_KINDS = [
  { id: 'draft', label: 'Draft', hint: 'Draft day, an hour before it starts, and when it’s on (never during picks)' },
  { id: 'joins', label: 'New teams & seasons', hint: 'Someone joins your league or claims a team, and when next season is set up' },
  { id: 'waivers', label: 'Waivers', hint: 'Your waiver turn is up' },
  { id: 'trades', label: 'Trades', hint: 'Trade offers, trades to review or vote on, and how they end' },
  { id: 'lineup', label: 'Lineup check', hint: 'Game day, when a starter is out, on bye or missing' },
  { id: 'results', label: 'Results & knockouts', hint: 'Your week’s score and awards, and when your players’ NFL team is eliminated' },
  { id: 'mentions', label: '@mentions and polls', hint: 'Someone tags you or starts a poll in chat' },
  { id: 'dms', label: 'Direct messages', hint: 'Someone sends you a private message' },
  { id: 'chat', label: 'Every chat message', hint: 'Off by default: busy leagues get chatty' },
] as const;

export type AlertKind = (typeof ALERT_KINDS)[number]['id'];
export type AlertPrefs = Record<AlertKind, boolean>;

export const DEFAULT_ALERT_PREFS: AlertPrefs = { draft: true, joins: true, waivers: true, trades: true, lineup: true, results: true, mentions: true, dms: true, chat: false };

export function readAlertPrefs(json: string | null | undefined): AlertPrefs {
  const prefs = { ...DEFAULT_ALERT_PREFS };
  if (!json) return prefs;
  try {
    const raw = JSON.parse(json) as Record<string, unknown>;
    for (const k of ALERT_KINDS) if (typeof raw[k.id] === 'boolean') prefs[k.id] = raw[k.id] as boolean;
  } catch {
    // keep the defaults
  }
  return prefs;
}

/** What the service worker shows. */
export interface AlertPayload {
  title: string;
  body: string;
  /** Opened when the notification is tapped. */
  url: string;
  /** A newer alert with the same tag replaces the older one on the phone. */
  tag?: string;
}

export interface PushStatus {
  /** The public key the browser subscribes with. */
  publicKey: string;
  prefs: AlertPrefs;
  /** How many devices have alerts on for this account. */
  devices: number;
  /** This device (by its endpoint) is subscribed. */
  thisDevice: boolean;
}
