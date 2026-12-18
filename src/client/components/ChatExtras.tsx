import { useEffect, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { Sheet } from './Sheet';
import { ErrorNote, TeamAvatar } from './ui';
import { LEAGUE_WORD, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_OPTION_MAX, mentionQuery, splitMentions } from '../../shared/chat';
import { CHAT_MAX_LENGTH } from '../../shared/rules';
import type { ChatGif, ChatMessage, GifSearchResult, TeamSummary } from '../../shared/types';

// ------------------------------------------------------------------ @mentions

/** Tapping a suggestion shouldn't take the keyboard away from the message box. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export function MentionSuggestions({
  text,
  teams,
  myTeamId,
  onPick,
}: {
  text: string;
  teams: readonly TeamSummary[];
  myTeamId: number | null;
  onPick: (next: string) => void;
}) {
  const q = mentionQuery(text);
  if (q == null) return null;
  const needle = q.toLowerCase();
  const matches = teams.filter((t) => t.id !== myTeamId && (t.name.toLowerCase().includes(needle) || t.managerName.toLowerCase().includes(needle)));
  const league = LEAGUE_WORD.startsWith(needle);
  if (!matches.length && !league) return null;
  const replace = (name: string) => onPick(`${text.slice(0, text.length - q.length - 1)}@${name} `);
  return (
    <div className="mention-list" role="listbox" aria-label="Mention a team">
      {matches.slice(0, 6).map((t) => (
        <button key={t.id} type="button" role="option" aria-selected="false" onMouseDown={keepFocus} onClick={() => replace(t.name)}>
          <TeamAvatar team={t} size={24} />
          <span className="grow ellipsis">{t.name}</span>
          <span className="small muted ellipsis">{t.managerName}</span>
        </button>
      ))}
      {league && (
        <button type="button" role="option" aria-selected="false" onMouseDown={keepFocus} onClick={() => replace(LEAGUE_WORD)}>
          <span className="mention-all" aria-hidden="true">
            📣
          </span>
          <span className="grow">@league</span>
          <span className="small muted">everyone</span>
        </button>
      )}
    </div>
  );
}

/** Message text with @mentions drawn as chips (yours highlighted). */
export function MessageText({ body, teamById, myTeamId }: { body: string; teamById: Map<number, TeamSummary>; myTeamId: number | null }) {
  return (
    <>
      {splitMentions(body).map((part, i) =>
        'text' in part ? (
          <span key={i}>{part.text}</span>
        ) : (
          <span key={i} className={`mention ${part.mention === 'all' || part.mention === myTeamId ? 'me' : ''}`}>
            @{part.mention === 'all' ? 'league' : (teamById.get(part.mention)?.name ?? 'someone')}
          </span>
        ),
      )}
    </>
  );
}

// ------------------------------------------------------------------ GIFs

export function GifImage({ gif }: { gif: ChatGif }) {
  const width = Math.min(220, gif.width);
  return (
    <img
      className="chat-gif"
      src={gif.url}
      alt={gif.title || 'GIF'}
      width={width}
      height={Math.round((gif.height / gif.width) * width)}
      loading="lazy"
    />
  );
}

export function GifPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (gif: ChatGif) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="GIFs">
      {open && <GifSearchBody onPick={onPick} />}
    </Sheet>
  );
}

function GifSearchBody({ onPick }: { onPick: (gif: ChatGif) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GifSearchResult['gifs'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const id = window.setTimeout(
      () => {
        api<GifSearchResult>(`/gifs?q=${encodeURIComponent(q.trim())}`)
          .then((r) => {
            if (!live) return;
            setResults(r.gifs);
            setError(null);
          })
          .catch((e) => live && setError((e as Error).message));
      },
      q ? 350 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [q]);

  return (
    <div className="stack-sm">
      <label className="search-box">
        <Search size={16} className="muted" />
        <input autoFocus placeholder="Search GIPHY" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" aria-label="Search GIFs" />
      </label>
      <ErrorNote error={error} />
      {results && results.length === 0 && <p className="small muted">No GIFs for that. Try another word.</p>}
      <div className="gif-grid">
        {(results ?? []).map((g) => (
          <button key={g.id} type="button" onClick={() => onPick({ id: g.id, url: g.url, width: g.width, height: g.height, title: g.title })}>
            <img src={g.previewUrl} alt={g.title || 'GIF'} loading="lazy" />
          </button>
        ))}
      </div>
      <p className="tiny muted gif-credit">Powered by GIPHY</p>
    </div>
  );
}

// ------------------------------------------------------------------ polls

export function PollCard({
  message,
  teamById,
  myTeamId,
  onVote,
  busy,
}: {
  message: ChatMessage;
  teamById: Map<number, TeamSummary>;
  myTeamId: number | null;
  onVote: (choice: number) => void;
  busy: boolean;
}) {
  const poll = message.poll!;
  const total = Object.values(poll.votes).reduce((s, v) => s + v.length, 0);
  return (
    <div className="poll" onClick={(e) => e.stopPropagation()}>
      <div className="poll-q">
        📊 <MessageText body={message.body} teamById={teamById} myTeamId={myTeamId} />
      </div>
      {poll.options.map((option, i) => {
        const voters = poll.votes[i] ?? [];
        const mine = myTeamId != null && voters.includes(myTeamId);
        const share = total ? Math.round((voters.length / total) * 100) : 0;
        return (
          <button key={i} type="button" className={`poll-option ${mine ? 'mine' : ''}`} disabled={busy || myTeamId == null} onClick={() => onVote(i)}>
            <span className="poll-bar" style={{ width: `${share}%` }} aria-hidden="true" />
            <span className="poll-label grow">
              {mine && <Check size={14} />} {option}
            </span>
            <span className="poll-voters" aria-label={`${voters.length} votes`}>
              {voters.slice(0, 4).map((id) => {
                const t = teamById.get(id);
                return t ? <TeamAvatar key={id} team={t} size={18} /> : null;
              })}
              <b>{voters.length}</b>
            </span>
          </button>
        );
      })}
      <span className="tiny muted">
        {total} vote{total === 1 ? '' : 's'} · tap to vote, tap again to take it back
      </span>
    </div>
  );
}

export function PollComposer({
  open,
  onClose,
  onPost,
}: {
  open: boolean;
  onClose: () => void;
  onPost: (question: string, options: string[]) => Promise<unknown>;
}) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const action = useAction();
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = question.trim().length > 0 && filled.length >= POLL_MIN_OPTIONS;
  const reset = () => {
    setQuestion('');
    setOptions(['', '']);
  };
  return (
    <Sheet open={open} onClose={onClose} title="New poll">
      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          void action.run(async () => {
            await onPost(question.trim(), filled);
            reset();
            onClose();
          });
        }}
      >
        <input
          aria-label="Question"
          placeholder="Ask the league… (who wins Sunday?)"
          value={question}
          maxLength={CHAT_MAX_LENGTH}
          onChange={(e) => setQuestion(e.target.value)}
        />
        {options.map((o, i) => (
          <div key={i} className="row">
            <input
              className="grow"
              aria-label={`Choice ${i + 1}`}
              placeholder={`Choice ${i + 1}`}
              value={o}
              maxLength={POLL_OPTION_MAX}
              onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {options.length > POLL_MIN_OPTIONS && (
              <button type="button" className="icon-btn" aria-label={`Remove choice ${i + 1}`} onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                <X size={16} />
              </button>
            )}
          </div>
        ))}
        {options.length < POLL_MAX_OPTIONS && (
          <button type="button" className="btn btn-ghost" onClick={() => setOptions([...options, ''])}>
            <Plus size={16} /> Add a choice
          </button>
        )}
        <ErrorNote error={action.error} />
        <button className="btn btn-primary btn-block" disabled={!ready || action.busy}>
          📊 Post poll
        </button>
      </form>
    </Sheet>
  );
}
