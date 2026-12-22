import { Fragment, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImagePlay, SendHorizontal, SmilePlus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Empty, ErrorNote, Loading, PlayerLabel, TeamAvatar } from '../components/ui';
import { useToast } from '../components/Toast';
import type { ChatMessage, ChatMove, ChatResponse, ChatWaiverTurn, LeagueDetail, TeamSummary, PlayerInfo } from '../../shared/types';
import { CHAT_MAX_LENGTH } from '../../shared/rules';
import { fmtDay, fmtTime } from '../format';
import { lazyPage } from '../stale';
import { markSeen, useUnreadDms } from '../chat-state';
import { DirectMessages } from '../components/DirectMessages';
import { QUICK_CHAT, buzz } from '../fun';
import { sounds } from '../sound';
import { MentionSuggestions, MessageText, PollCard } from '../components/ChatExtras';
import { AwardsPost } from '../components/AwardsPost';
import { DraftRecapPost } from '../components/DraftRecapPost';
import { ChatMedia, MediaPanel, rememberSent } from '../components/MediaPanel';
import { PhotoSend } from '../components/PhotoSend';
import { encodeMentions } from '../../shared/chat';
import type { ChatGif } from '../../shared/types';
import { Link, useSearchParams } from 'react-router-dom';
import { weekLabel } from '../../shared/weeks';
import { fmtWaiverDate, type WaiverSettings } from '../../shared/waivers';

interface Activity {
  transactions: { id: number; teamId: number; type: string; addPlayerId: string | null; dropPlayerId: string | null; createdAt: string }[];
  players: Record<string, PlayerInfo>;
}

type FeedItem = { kind: 'msg'; at: string; msg: ChatMessage } | { kind: 'tx'; at: string; tx: Activity['transactions'][number] };

const ONLY_EMOJI = /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u;

// The meme maker loads when it's opened.
const MemeMaker = lazyPage(() => import('../components/MemeMaker').then((m) => ({ default: m.MemeMaker })));

/** The league chat, and private messages with one team at a time. */
export function ChatPage() {
  const { league } = useLeague();
  const [params, setParams] = useSearchParams();
  const member = league.myTeamId != null;
  const dmParam = params.get('dm');
  const tab = member && (dmParam != null || params.get('tab') === 'dms') ? 'dms' : 'league';
  const withTeamId = dmParam ? Number(dmParam) : null;
  const dmUnread = useUnreadDms(league.id, league.myTeamId);
  const open = (next: { tab?: string; dm?: number | null }) => {
    const p = new URLSearchParams();
    if (next.dm != null) p.set('dm', String(next.dm));
    else if (next.tab === 'dms') p.set('tab', 'dms');
    setParams(p, { replace: true });
  };
  return (
    <>
      {member && withTeamId == null && (
        <div className="chat-tabs" role="tablist" aria-label="Chat">
          <button role="tab" aria-selected={tab === 'league'} className={tab === 'league' ? 'on' : ''} onClick={() => open({})}>
            💬 League
          </button>
          <button role="tab" aria-selected={tab === 'dms'} className={tab === 'dms' ? 'on' : ''} onClick={() => open({ tab: 'dms' })}>
            ✉️ Messages{dmUnread > 0 && <span className="chat-tab-badge">{dmUnread > 9 ? '9+' : dmUnread}</span>}
          </button>
        </div>
      )}
      {tab === 'dms' ? (
        <div className="chat">
          <DirectMessages league={league} withTeamId={withTeamId} onOpen={(id) => open({ tab: 'dms', dm: id })} />
        </div>
      ) : (
        <LeagueChat />
      )}
    </>
  );
}

function LeagueChat() {
  const { league } = useLeague();
  const member = league.myTeamId != null;
  const chat = useApi<ChatResponse>(member ? `/leagues/${league.id}/chat` : null, 4000);
  const activity = useApi<Activity>(`/leagues/${league.id}/transactions`, 30_000);
  const [text, setText] = useState('');
  const [picker, setPicker] = useState<number | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [memeOpen, setMemeOpen] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [memePhoto, setMemePhoto] = useState<File | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const send = useAction();
  const react = useAction();
  const toast = useToast();
  const bottom = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastCount = useRef(0);

  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);

  const feed = useMemo<FeedItem[]>(() => {
    // Pickups and drops are posted in chat; older ones (and trades) come from the activity feed.
    const posted = new Set((chat.data?.messages ?? []).flatMap((m) => (m.move ? [m.move.txId] : [])));
    const items: FeedItem[] = [
      ...(chat.data?.messages ?? []).map((msg) => ({ kind: 'msg' as const, at: msg.createdAt, msg })),
      ...(activity.data?.transactions ?? []).filter((tx) => !posted.has(tx.id)).map((tx) => ({ kind: 'tx' as const, at: tx.createdAt, tx })),
    ];
    return items.sort((a, b) => a.at.localeCompare(b.at));
  }, [chat.data, activity.data]);

  const latestId = chat.data?.messages.at(-1)?.id ?? 0;
  // Only the newest waiver post's clock is still running.
  const latestWaiverPost = chat.data?.messages.findLast((m) => m.waiverTurn)?.id ?? null;
  useEffect(() => {
    if (latestId) markSeen(league.id, latestId);
  }, [latestId, league.id]);

  // A pop when someone else's message arrives (not on first load, not your own).
  const heardId = useRef<number | null>(null);
  useEffect(() => {
    const messages = chat.data?.messages ?? [];
    if (heardId.current != null && messages.some((m) => m.id > heardId.current! && m.teamId !== league.myTeamId)) sounds.message();
    if (messages.length) heardId.current = Math.max(heardId.current ?? 0, latestId);
  }, [chat.data, latestId, league.myTeamId]);

  // Follow new messages to the bottom.
  useEffect(() => {
    if (feed.length !== lastCount.current) {
      bottom.current?.scrollIntoView({ behavior: lastCount.current === 0 ? 'auto' : 'smooth', block: 'end' });
      lastCount.current = feed.length;
    }
  }, [feed.length]);

  const postNow = async (body: string, extra: { gif?: ChatGif & { query?: string }; poll?: string[] } = {}) => {
    const res = await api<ChatResponse>(`/leagues/${league.id}/chat`, {
      body: { body: encodeMentions(body, league.teams), ...extra },
    });
    chat.setData(res);
    buzz(15);
    sounds.confirm();
  };
  const post = (body: string, extra: { gif?: ChatGif & { query?: string } } = {}) =>
    send.run(async () => {
      await postNow(body, extra);
      setText('');
    });

  const toggle = (messageId: number, emoji: string) =>
    react.run(async () => {
      const res = await api<ChatResponse>(`/leagues/${league.id}/chat/${messageId}/reactions`, { body: { emoji } });
      chat.setData(res);
      setPicker(null);
      buzz(10);
    });

  const vote = (messageId: number, choice: number) =>
    react.run(async () => {
      const res = await api<ChatResponse>(`/leagues/${league.id}/chat/${messageId}/vote`, { body: { choice } });
      chat.setData(res);
      buzz(10);
    });

  const remove = (messageId: number) =>
    react.run(async () => {
      if (!window.confirm('Delete this message?')) return;
      const res = await api<ChatResponse>(`/leagues/${league.id}/chat/${messageId}`, { method: 'DELETE' });
      chat.setData(res);
      setPicker(null);
      toast('Message deleted', '🗑️');
    });

  if (member && chat.error) return <ErrorNote error={chat.error} />;
  if ((member && !chat.data) || !activity.data) return <Loading label="Opening the studio chat…" />;
  const emojis = chat.data?.reactions ?? [];

  let lastDay = '';
  return (
    <div className="chat">
      {!member && <div className="callout small">Sign in to your team to read and send messages. League moves are shown below.</div>}
      {feed.length === 0 && (
        <Empty emoji="💬" title="It’s quiet in the gallery">
          Start the trash talk. Your league is waiting.
        </Empty>
      )}
      {feed.map((item, i) => {
        const day = fmtDay(item.at);
        const header = day !== lastDay ? <div className="chat-day">{day}</div> : null;
        lastDay = day;
        if (item.kind === 'tx') {
          const team = teamById.get(item.tx.teamId);
          const players = activity.data!.players;
          return (
            <Fragment key={`tx${item.tx.id}`}>
              {header}
              <div className="feed-event">
                {team && <TeamAvatar team={team} size={30} />}
                <div className="players">
                  <span className="small">
                    <strong>{team?.name ?? 'A team'}</strong>{' '}
                    <span className="muted">
                      · {item.tx.type.startsWith('commish_') ? 'by the commissioner · ' : item.tx.type.startsWith('waiver_') ? 'waiver claim · ' : ''}
                      {fmtTime(item.tx.createdAt)}
                    </span>
                  </span>
                  {item.tx.addPlayerId && (
                    <span>
                      {item.tx.type === 'trade' ? <span className="tx tx-trade">⇄ TRADE</span> : <span className="tx tx-add">+ ADD</span>} <PlayerLabel player={players[item.tx.addPlayerId]} fallbackId={item.tx.addPlayerId} />
                    </span>
                  )}
                  {item.tx.dropPlayerId && (
                    <span>
                      <span className="tx tx-drop">− DROP</span> <PlayerLabel player={players[item.tx.dropPlayerId]} fallbackId={item.tx.dropPlayerId} />
                    </span>
                  )}
                </div>
              </div>
            </Fragment>
          );
        }
        const m = item.msg;
        const mine = m.teamId != null && m.teamId === league.myTeamId;
        const team = m.teamId != null ? teamById.get(m.teamId) : undefined;
        const moveTeam = m.move ? teamById.get(m.move.teamId) : undefined;
        const big = !m.gif && !m.poll && ONLY_EMOJI.test(m.body) && [...m.body.replace(/\s/g, '')].length <= 6;
        const reactions = Object.entries(m.reactions);
        const canDelete = mine || league.isCommissioner;
        // Messages from one manager a few minutes apart read as one group:
        // the name on the first, the avatar and time on the last.
        const joinsPrev = !header && sameSender(feed[i - 1], m);
        const joinsNext = sameSender(feed[i + 1], m) && fmtDay(feed[i + 1]!.at) === day;
        return (
          <Fragment key={m.id}>
            {header}
            <div className={`msg ${mine ? 'mine' : ''} ${big ? 'big' : ''} ${joinsPrev ? 'joined' : ''}`}>
              {!mine && (
                <span className="avatar-slot">
                  {m.move ? (
                    moveTeam && !joinsNext ? <TeamAvatar team={moveTeam} size={30} /> : null
                  ) : m.awards || m.draftRecap || m.waiverTurn || m.nextSeason ? (
                    <span className="avatar-initials avatar-emoji" style={{ width: 30, height: 30, fontSize: 17, background: 'linear-gradient(135deg, #ffc94d, #ff7a59)' }}>
                      🎨
                    </span>
                  ) : team && !joinsNext ? (
                    <TeamAvatar team={team} size={30} />
                  ) : null}
                </span>
              )}
              <div className="bubble-wrap">
                {!mine && !joinsPrev && (
                  <span className="msg-author">{m.move ? (moveTeam?.name ?? 'Former manager') : m.awards || m.draftRecap || m.waiverTurn || m.nextSeason ? 'Mona Lisa' : (team?.name ?? 'Former manager')}</span>
                )}
                <div
                  className={`bubble ${m.gif && !m.body ? 'gif-only' : ''} ${m.poll || m.awards || m.draftRecap || m.waiverTurn || m.nextSeason ? 'has-poll' : ''} ${m.move ? 'move-bubble' : ''}`}
                  onClick={() => setPicker(picker === m.id ? null : m.id)}
                  title="Tap to react"
                >
                  {m.move ? (
                    <MoveLines move={m.move} at={m.createdAt} />
                  ) : m.nextSeason ? (
                    <div className="waiver-post">
                      <span className="tiny muted">🏆 Run it back</span>
                      <strong>The {m.nextSeason.season} season is set up</strong>
                      <span className="small muted">Same league and settings, fresh draft. Returning teams are already in.</span>
                      <Link className="btn btn-small btn-gold" to={`/l/${m.nextSeason.leagueId}`} onClick={(e) => e.stopPropagation()}>
                        Go to {m.nextSeason.season}
                      </Link>
                    </div>
                  ) : m.waiverTurn ? (
                    <WaiverTurnPost league={league} post={m.waiverTurn} current={m.id === latestWaiverPost} teamById={teamById} />
                  ) : m.awards ? (
                    <AwardsPost league={league} recap={m.awards} teamById={teamById} />
                  ) : m.draftRecap ? (
                    <DraftRecapPost league={league} report={m.draftRecap} teamById={teamById} />
                  ) : m.poll ? (
                    <PollCard message={m} teamById={teamById} myTeamId={league.myTeamId} busy={react.busy} onVote={(c) => void vote(m.id, c)} />
                  ) : (
                    <>
                      {m.gif && <ChatMedia gif={m.gif} />}
                      {m.body && <MessageText body={m.body} teamById={teamById} myTeamId={league.myTeamId} />}
                    </>
                  )}
                </div>
                {picker === m.id && (
                  <div className="react-picker" role="group" aria-label="React">
                    {emojis.map((e) => (
                      <button key={e} onClick={() => void toggle(m.id, e)} aria-label={`React ${e}`}>
                        {e}
                      </button>
                    ))}
                    {canDelete && (
                      <button onClick={() => void remove(m.id)} aria-label="Delete message" style={{ fontSize: 16, color: 'var(--coral)' }}>
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                )}
                {reactions.length > 0 && (
                  <div className="reactions">
                    {reactions.map(([emoji, teams]) => (
                      <button
                        key={emoji}
                        className={`reaction ${league.myTeamId != null && teams.includes(league.myTeamId) ? 'on' : ''}`}
                        onClick={() => void toggle(m.id, emoji)}
                        title={teams.map((id) => teamById.get(id)?.name ?? 'Someone').join(', ')}
                      >
                        {emoji} {teams.length}
                      </button>
                    ))}
                    <button className="reaction" aria-label="Add reaction" onClick={() => setPicker(picker === m.id ? null : m.id)}>
                      <SmilePlus size={14} />
                    </button>
                  </div>
                )}
                {!joinsNext && <span className="msg-time">{fmtTime(m.createdAt)}</span>}
              </div>
            </div>
          </Fragment>
        );
      })}
      <ErrorNote error={react.error} />
      <div ref={bottom} className="chat-end" />

      {member && (
        <div className="composer">
          <div className="composer-inner">
            {text.length === 0 && (
              <div className="quick-row">
                {QUICK_CHAT.map((q) => (
                  <button key={q} className="chip" disabled={send.busy} onClick={() => void post(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            <MentionSuggestions
              text={text}
              teams={league.teams}
              myTeamId={league.myTeamId}
              onPick={(next) => {
                setText(next);
                // The box keeps focus on a tap; put it back if it didn't (keyboard users).
                requestAnimationFrame(() => {
                  const el = inputRef.current;
                  if (!el || document.activeElement === el) return;
                  el.focus();
                  el.setSelectionRange(el.value.length, el.value.length);
                });
              }}
            />
            <ErrorNote error={send.error} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) void post(text);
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
              <button type="button" className="composer-tool" aria-label="GIFs, memes and clips" onClick={() => setGifOpen(true)}>
                <ImagePlay size={20} />
              </button>
              <input
                ref={inputRef}
                aria-label="Message"
                placeholder="Talk your trash… @ to tag"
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
          <MediaPanel
            open={gifOpen}
            onClose={() => setGifOpen(false)}
            enabled={chat.data?.gifs ?? false}
            onMeme={() => {
              setGifOpen(false);
              setMemePhoto(null);
              setMemeOpen(true);
            }}
            onPick={(item) => {
              setGifOpen(false);
              const { query, ...media } = item;
              rememberSent(media);
              void post(text, {
                gif: { id: media.id, url: media.url, width: media.width, height: media.height, title: media.title, kind: media.kind, previewUrl: media.previewUrl, query },
              });
            }}
          />
          <PhotoSend
            file={photoFile}
            caption={text}
            onClose={() => setPhotoFile(null)}
            onMeme={(file) => {
              setPhotoFile(null);
              setMemePhoto(file);
              setMemeOpen(true);
            }}
            onSend={async (photo, caption) => {
              const res = await api<ChatResponse>(`/leagues/${league.id}/chat/meme`, {
                body: { data: photo.data, width: photo.width, height: photo.height, title: 'Photo', body: encodeMentions(caption, league.teams), photo: true },
              });
              chat.setData(res);
              setPhotoFile(null);
              setText('');
              buzz(15);
              sounds.confirm();
            }}
          />
          {memeOpen && (
            <Suspense fallback={null}>
          <MemeMaker
            league={league}
            open={memeOpen}
            onClose={() => setMemeOpen(false)}
            photo={memePhoto}
            text={encodeMentions(text, league.teams)}
            onPosted={(res) => {
              chat.setData(res);
              setMemeOpen(false);
              setText('');
              buzz(15);
              sounds.confirm();
            }}
          />
            </Suspense>
          )}
        </div>
      )}
    </div>
  );
}

const GROUP_GAP_MS = 5 * 60_000;

/** Who a message reads as from: a team, a team's pickup/drop post, or Mona Lisa. */
function senderOf(m: ChatMessage): string {
  return m.move ? `move:${m.move.teamId}` : String(m.teamId);
}

/** "3h 12m": time left on a waiver turn. */
function timeLeft(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** Mona Lisa's waiver post: who's up, until when, and who's next (or that the week's waivers are done). */
function WaiverTurnPost({ league, post, current, teamById }: { league: LeagueDetail; post: ChatWaiverTurn; current: boolean; teamById: Map<number, TeamSummary> }) {
  const zone = { timeZone: post.timeZone } as WaiverSettings;
  const label = weekLabel(post.week);
  if (post.teamId == null) {
    return (
      <div className="waiver-post">
        <span className="tiny muted">⏳ Waivers · {label}</span>
        <strong>✅ Waivers are done for the week</strong>
        {post.nextOpenAt && <span className="small muted">Next waivers open {fmtWaiverDate(Date.parse(post.nextOpenAt), zone)}</span>}
      </div>
    );
  }
  const team = teamById.get(post.teamId);
  const next = post.nextTeamId != null ? teamById.get(post.nextTeamId) : undefined;
  const mine = post.teamId === league.myTeamId;
  const deadline = post.deadline ? Date.parse(post.deadline) : null;
  const left = deadline != null ? deadline - Date.now() : 0;
  return (
    <div className="waiver-post">
      <span className="tiny muted">
        ⏳ Waivers · {label} · turn {post.turn} of {post.turns}
      </span>
      <span className="waiver-post-team">
        {team && <TeamAvatar team={team} size={26} />}
        <strong>{mine ? 'You’re up!' : `${team?.name ?? 'A team'} is up`}</strong>
      </span>
      {deadline != null && (
        <span className="small">
          Deadline <strong>{fmtWaiverDate(deadline, zone)}</strong>
        </span>
      )}
      {deadline != null && (
        <span className={`small waiver-post-left ${current && left > 0 ? '' : 'over'}`}>{current && left > 0 ? `⏱ ${timeLeft(left)} left to make an add/drop` : 'Turn over'}</span>
      )}
      {next && <span className="small muted">Next up: {next.id === league.myTeamId ? 'you' : next.name}</span>}
      {mine && current && left > 0 && (
        <Link className="btn btn-small btn-gold" to={`/l/${league.id}/players`} onClick={(e) => e.stopPropagation()}>
          Make your add/drop
        </Link>
      )}
    </div>
  );
}

/** A pickup or drop post: what came in and what went out. */
function MoveLines({ move, at }: { move: ChatMove; at: string }) {
  const how = move.type.startsWith('commish_') ? 'By the commissioner' : move.type.startsWith('waiver_') ? 'Waiver claim' : 'Free agent move';
  return (
    <div className="move-post">
      <span className="tiny muted">
        🔄 {how} · {fmtTime(at)}
      </span>
      {move.add && (
        <span>
          <span className="tx tx-add">+ ADD</span> <PlayerLabel player={move.add} />
        </span>
      )}
      {move.drop && (
        <span>
          <span className="tx tx-drop">− DROP</span> <PlayerLabel player={move.drop} />
        </span>
      )}
    </div>
  );
}

function sameSender(other: FeedItem | undefined, m: ChatMessage): boolean {
  return (
    other?.kind === 'msg' &&
    senderOf(other.msg) === senderOf(m) &&
    Math.abs(Date.parse(other.msg.createdAt) - Date.parse(m.createdAt)) < GROUP_GAP_MS
  );
}
