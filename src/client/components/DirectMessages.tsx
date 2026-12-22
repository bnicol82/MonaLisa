import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, SendHorizontal } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { Empty, ErrorNote, Loading, TeamAvatar } from './ui';
import { ChatMedia } from './MediaPanel';
import { PhotoSend } from './PhotoSend';
import type { DirectMessage, DmInbox, LeagueDetail } from '../../shared/types';
import { CHAT_MAX_LENGTH } from '../../shared/rules';
import { fmtDay, fmtTime } from '../format';
import { buzz } from '../fun';
import { sounds } from '../sound';

import { DM_EVENT } from '../chat-state';

/** Private 1-on-1 messages with the other teams in the league. */
export function DirectMessages({ league, withTeamId, onOpen }: { league: LeagueDetail; withTeamId: number | null; onOpen: (teamId: number | null) => void }) {
  const inbox = useApi<DmInbox>(`/leagues/${league.id}/dms`, 10_000);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);
  const other = withTeamId != null ? teamById.get(withTeamId) : undefined;

  if (other) return <Conversation league={league} teamId={other.id} onBack={() => onOpen(null)} onRead={() => void inbox.reload()} />;
  if (inbox.error) return <ErrorNote error={inbox.error} />;
  if (!inbox.data) return <Loading label="Opening your messages…" />;
  const threads = inbox.data.threads.filter((t) => teamById.has(t.teamId));
  if (threads.length === 0) {
    return (
      <Empty emoji="✉️" title="No one to message yet">
        Once other teams join, you can message them privately here.
      </Empty>
    );
  }
  return (
    <div className="dm-list" role="list">
      {threads.map((t) => {
        const team = teamById.get(t.teamId)!;
        return (
          <button key={t.teamId} type="button" role="listitem" className={`dm-thread ${t.unread ? 'unread' : ''}`} onClick={() => onOpen(t.teamId)}>
            <TeamAvatar team={team} size={40} />
            <span className="dm-thread-text">
              <strong className="ellipsis">{team.name}</strong>
              <span className="small muted ellipsis">
                {t.last ? `${t.last.fromTeamId === league.myTeamId ? 'You: ' : ''}${t.last.body}` : 'Tap to message privately'}
              </span>
            </span>
            <span className="dm-thread-side">
              {t.last && <span className="tiny faint">{fmtDay(t.last.createdAt) === fmtDay(new Date().toISOString()) ? fmtTime(t.last.createdAt) : fmtDay(t.last.createdAt)}</span>}
              {t.unread > 0 && <span className="badge-count">{t.unread}</span>}
            </span>
          </button>
        );
      })}
      <p className="tiny faint" style={{ textAlign: 'center', marginTop: 8 }}>
        🔒 Only you and the other team see these. Trades still go through the trade screen.
      </p>
    </div>
  );
}

function Conversation({ league, teamId, onBack, onRead }: { league: LeagueDetail; teamId: number; onBack: () => void; onRead: () => void }) {
  const thread = useApi<DirectMessage[]>(`/leagues/${league.id}/dms/${teamId}`, 4000);
  const [text, setText] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const send = useAction();
  const bottom = useRef<HTMLDivElement>(null);
  const team = league.teams.find((t) => t.id === teamId)!;
  const messages = thread.data ?? [];
  const lastId = messages.at(-1)?.id ?? 0;

  // Opening the thread marks it read: refresh the badges.
  useEffect(() => {
    if (!thread.data) return;
    onRead();
    window.dispatchEvent(new Event(DM_EVENT));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, thread.data != null]);

  // A pop when they write back (not on first load).
  const heard = useRef<number | null>(null);
  useEffect(() => {
    if (heard.current != null && messages.some((m) => m.id > heard.current! && m.fromTeamId !== league.myTeamId)) sounds.message();
    if (messages.length) heard.current = Math.max(heard.current ?? 0, lastId);
  }, [messages, lastId, league.myTeamId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [lastId]);

  const post = () =>
    send.run(async () => {
      const res = await api<DirectMessage[]>(`/leagues/${league.id}/dms/${teamId}`, { body: { body: text } });
      thread.setData(res);
      setText('');
      buzz(15);
      sounds.confirm();
    });

  let lastDay = '';
  return (
    <div className="dm-convo">
      <div className="dm-head">
        <button className="icon-btn" aria-label="Back to messages" onClick={onBack}>
          <ChevronLeft size={22} />
        </button>
        <TeamAvatar team={team} size={32} />
        <span className="dm-thread-text">
          <strong className="ellipsis">{team.name}</strong>
          {team.managerName && <span className="tiny muted ellipsis">{team.managerName} · private</span>}
        </span>
      </div>
      {thread.error && <ErrorNote error={thread.error} />}
      {!thread.data && !thread.error && <Loading label="Opening the conversation…" />}
      {thread.data && messages.length === 0 && (
        <Empty emoji="🤫" title={`Start a private chat with ${team.name}`}>
          Float a trade idea, plan a waiver move, or talk trash one-on-one.
        </Empty>
      )}
      {messages.map((m) => {
        const day = fmtDay(m.createdAt);
        const header = day !== lastDay ? <div className="chat-day">{day}</div> : null;
        lastDay = day;
        const mine = m.fromTeamId === league.myTeamId;
        return (
          <Fragment key={m.id}>
            {header}
            <div className={`msg ${mine ? 'mine' : ''}`}>
              <div className="bubble-wrap">
                <div className={`bubble ${m.photo && !m.body ? 'gif-only' : ''}`}>
                  {m.photo && <ChatMedia gif={{ id: String(m.id), url: m.photo.url, width: m.photo.width, height: m.photo.height, title: 'Photo', kind: 'custom' }} />}
                  {m.body && <span className="msg-text">{m.body}</span>}
                </div>
                <span className="msg-time">{fmtTime(m.createdAt)}</span>
              </div>
            </div>
          </Fragment>
        );
      })}
      <div ref={bottom} className="chat-end" />
      <div className="composer">
        <div className="composer-inner">
          <ErrorNote error={send.error} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void post();
            }}
          >
            <button type="button" className="composer-tool" aria-label="Send a photo" onClick={() => photoInput.current?.click()}>
              <Camera size={20} />
            </button>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                setPhotoFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
            <input
              aria-label={`Message ${team.name}`}
              placeholder={`Message ${team.name} privately…`}
              value={text}
              maxLength={CHAT_MAX_LENGTH}
              onChange={(e) => setText(e.target.value)}
              enterKeyHint="send"
            />
            <button className="send-btn" aria-label="Send" disabled={send.busy || !text.trim()}>
              <SendHorizontal size={20} />
            </button>
          </form>
        </div>
      </div>
      <PhotoSend
        title={`Send ${team.name} a photo`}
        file={photoFile}
        caption={text}
        onClose={() => setPhotoFile(null)}
        onSend={async (photo, caption) => {
          const res = await api<DirectMessage[]>(`/leagues/${league.id}/dms/${teamId}`, {
            body: { body: caption, photo: { data: photo.data, width: photo.width, height: photo.height } },
          });
          thread.setData(res);
          setPhotoFile(null);
          setText('');
          buzz(15);
          sounds.confirm();
        }}
      />
    </div>
  );
}
