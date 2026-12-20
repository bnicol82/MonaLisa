/** Remembers the last chat message seen per league, so the nav can show an unread count. */
import { useEffect, useState } from 'react';
import { api } from './api';
import type { ChatResponse, DmInbox } from '../shared/types';

const key = (leagueId: string) => `ml-chat-seen:${leagueId}`;
const EVENT = 'ml-chat-seen';
/** A direct-message thread was opened (and so read). */
export const DM_EVENT = 'ml-dm-read';

export function lastSeen(leagueId: string): number {
  return Number(localStorage.getItem(key(leagueId)) ?? 0);
}

export function markSeen(leagueId: string, messageId: number): void {
  if (messageId > lastSeen(leagueId)) {
    localStorage.setItem(key(leagueId), String(messageId));
    window.dispatchEvent(new Event(EVENT));
  }
}

/** Messages from other teams newer than the last one seen (checked every 20 seconds). */
export function useUnreadChat(leagueId: string, myTeamId: number | null): number {
  const [messages, setMessages] = useState<ChatResponse['messages']>([]);
  const [seen, setSeen] = useState(() => lastSeen(leagueId));

  useEffect(() => {
    if (myTeamId == null) return;
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      api<ChatResponse>(`/leagues/${leagueId}/chat?limit=30`)
        .then((r) => alive && setMessages(r.messages))
        .catch(() => {});
    };
    load();
    const id = window.setInterval(load, 20_000);
    const onSeen = () => setSeen(lastSeen(leagueId));
    window.addEventListener(EVENT, onSeen);
    return () => {
      alive = false;
      window.clearInterval(id);
      window.removeEventListener(EVENT, onSeen);
    };
  }, [leagueId, myTeamId]);

  return messages.filter((m) => m.id > seen && (m.move?.teamId ?? m.teamId) !== myTeamId).length;
}

/** Unread direct messages (checked every 20 seconds, and when a thread is opened). */
export function useUnreadDms(leagueId: string, myTeamId: number | null): number {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (myTeamId == null) return;
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      api<DmInbox>(`/leagues/${leagueId}/dms`)
        .then((r) => alive && setUnread(r.unread))
        .catch(() => {});
    };
    load();
    const id = window.setInterval(load, 20_000);
    window.addEventListener(DM_EVENT, load);
    return () => {
      alive = false;
      window.clearInterval(id);
      window.removeEventListener(DM_EVENT, load);
    };
  }, [leagueId, myTeamId]);
  return unread;
}
