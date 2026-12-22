/**
 * The chat media panel: KLIPY GIFs, memes and clips (with sound), football reactions,
 * favorites and recently sent (both kept on this device), fantasy quick searches, and a
 * door to the meme maker. Also how a message's picture or clip is shown.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, SendHorizontal, Star, Volume2, VolumeX, Wand2, X } from 'lucide-react';
import { api } from '../api';
import { Sheet } from './Sheet';
import { ErrorNote } from './ui';
import type { ChatGif, MediaItem, MediaSearchResult } from '../../shared/types';

// ------------------------------------------------------------------ in a message

export function ChatMedia({ gif }: { gif: ChatGif }) {
  const width = Math.min(240, gif.width);
  const height = Math.round((gif.height / gif.width) * width);
  if (gif.kind === 'clip') return <ChatClip gif={gif} width={width} height={height} />;
  if (gif.kind === 'custom') return <ChatPicture gif={gif} width={width} height={height} />;
  return <img className="chat-gif" src={gif.url} alt={gif.title || 'GIF'} width={width} height={height} loading="lazy" />;
}

/** Photos and memes sent in the league: tap to see them full screen. */
function ChatPicture({ gif, width, height }: { gif: ChatGif; width: number; height: number }) {
  const [big, setBig] = useState(false);
  const alt = gif.title || 'Picture';
  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big]);
  return (
    <>
      <button type="button" className="chat-picture" aria-label={`View ${alt.toLowerCase()} full screen`} onClick={(e) => { e.stopPropagation(); setBig(true); }}>
        <img className="chat-gif" src={gif.url} alt={alt} width={width} height={height} loading="lazy" />
      </button>
      {big &&
        createPortal(
          <div className="picture-viewer" role="dialog" aria-label={alt} onClick={(e) => { e.stopPropagation(); setBig(false); }}>
            <img src={gif.url} alt={alt} />
            <button type="button" className="picture-close" aria-label="Close">
              <X size={22} />
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Clips play silently on a loop; tap for sound. */
function ChatClip({ gif, width, height }: { gif: ChatGif; width: number; height: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  return (
    <button
      type="button"
      className="chat-clip"
      style={{ width, height }}
      aria-label={muted ? 'Play with sound' : 'Mute'}
      onClick={(e) => {
        e.stopPropagation();
        const v = video.current;
        if (!v) return;
        if (muted) v.currentTime = 0;
        v.muted = !muted;
        void v.play().catch(() => {});
        setMuted(!muted);
      }}
    >
      <video ref={video} src={gif.url} poster={gif.previewUrl ?? undefined} width={width} height={height} muted autoPlay loop playsInline preload="metadata" />
      <span className="clip-sound">{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}</span>
    </button>
  );
}

// ------------------------------------------------------------------ the panel

type Tab = 'trending' | 'gifs' | 'memes' | 'clips' | 'football' | 'favorites' | 'recent';

const TABS: { id: Tab; label: string }[] = [
  { id: 'trending', label: '🔥 Trending' },
  { id: 'gifs', label: 'GIFs' },
  { id: 'memes', label: '😂 Memes' },
  { id: 'clips', label: '🎬 Clips' },
  { id: 'football', label: '🏈 Football' },
  { id: 'favorites', label: '⭐ Favorites' },
  { id: 'recent', label: '🕒 Recent' },
];

/** Fantasy quick searches: label → what to search for. */
export const QUICK_SEARCHES: { label: string; q: string }[] = [
  { label: 'Trash Talk', q: 'trash talk' },
  { label: 'Bad Beats', q: 'bad beat' },
  { label: 'Touchdown', q: 'touchdown' },
  { label: 'Choke Job', q: 'choke' },
  { label: 'Injuries', q: 'injury' },
  { label: 'Victory Lap', q: 'victory lap' },
  { label: 'I’m Cooked', q: 'im cooked' },
  { label: 'Referee Blunders', q: 'bad call referee' },
  { label: 'Eliminated', q: 'eliminated' },
  { label: 'Championship', q: 'champions' },
];

const FAV_KEY = 'monalisa.media.favorites';
const RECENT_KEY = 'monalisa.media.recent';

function readList(key: string): MediaItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as MediaItem[]).filter((x) => x && typeof x.url === 'string') : [];
  } catch {
    return [];
  }
}
function writeList(key: string, list: MediaItem[], max: number) {
  localStorage.setItem(key, JSON.stringify(list.slice(0, max)));
}
/** Remember something that was just sent (for the Recent tab). */
export function rememberSent(item: MediaItem) {
  writeList(RECENT_KEY, [item, ...readList(RECENT_KEY).filter((x) => x.url !== item.url)], 40);
}

export type PickedMedia = MediaItem & { query?: string };

export function MediaPanel({
  open,
  onClose,
  enabled,
  onPick,
  onMeme,
}: {
  open: boolean;
  onClose: () => void;
  /** KLIPY search is set up. */
  enabled: boolean;
  onPick: (item: PickedMedia) => void;
  onMeme: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Reactions">
      {open && <MediaBody enabled={enabled} onPick={onPick} onMeme={onMeme} />}
    </Sheet>
  );
}

function MediaBody({ enabled, onPick, onMeme }: { enabled: boolean; onPick: (item: PickedMedia) => void; onMeme: () => void }) {
  const [tab, setTab] = useState<Tab>(enabled ? 'trending' : 'favorites');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [favorites, setFavorites] = useState<MediaItem[]>(() => readList(FAV_KEY));
  /** Tapped once: shown big with Send / Cancel before it goes out. */
  const [picked, setPicked] = useState<PickedMedia | null>(null);
  const recent = readList(RECENT_KEY);
  const local = tab === 'favorites' || tab === 'recent';

  /** What a tab searches on KLIPY. */
  const request = (t: Tab, text: string): { kind: string; q: string } => {
    const term = text.trim();
    if (t === 'memes') return { kind: 'meme', q: term };
    if (t === 'clips') return { kind: 'clip', q: term };
    if (t === 'football') return { kind: 'gif', q: term ? `football ${term}` : 'nfl football' };
    return { kind: 'gif', q: term };
  };

  useEffect(() => {
    if (local || !enabled) return;
    let live = true;
    const { kind, q: query } = request(tab, q);
    setLoading(true);
    const id = window.setTimeout(
      () => {
        api<MediaSearchResult>(`/media?kind=${kind}&q=${encodeURIComponent(query)}`)
          .then((r) => {
            if (!live) return;
            setItems(r.items);
            setPage(1);
            setHasNext(r.hasNext);
            setError(null);
          })
          .catch((e) => live && setError((e as Error).message))
          .finally(() => live && setLoading(false));
      },
      q ? 350 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, q, enabled, local]);

  const more = () => {
    const { kind, q: query } = request(tab, q);
    setLoading(true);
    api<MediaSearchResult>(`/media?kind=${kind}&q=${encodeURIComponent(query)}&page=${page + 1}`)
      .then((r) => {
        setItems((prev) => [...(prev ?? []), ...r.items.filter((x) => !(prev ?? []).some((p) => p.id === x.id))]);
        setPage(page + 1);
        setHasNext(r.hasNext);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  };

  const isFav = (item: MediaItem) => favorites.some((f) => f.url === item.url);
  const toggleFav = (item: MediaItem) => {
    const next = isFav(item) ? favorites.filter((f) => f.url !== item.url) : [item, ...favorites];
    writeList(FAV_KEY, next, 80);
    setFavorites(next.slice(0, 80));
  };

  const needle = q.trim().toLowerCase();
  const shown = local ? (tab === 'favorites' ? favorites : recent).filter((x) => !needle || x.title.toLowerCase().includes(needle)) : (items ?? []);
  const quick = (term: string) => {
    if (tab === 'trending' || local) setTab('gifs');
    setQ(term);
  };

  return (
    <div className="stack-sm media-panel">
      <button type="button" className="meme-door" onClick={onMeme}>
        <Wand2 size={18} />
        <span className="grow">
          <strong>Make a meme</strong>
          <small>Your league’s teams, logos, scores and eliminations</small>
        </span>
        <span aria-hidden="true">→</span>
      </button>
      <label className="search-box">
        <Search size={16} className="muted" />
        <input
          placeholder={local ? `Search your ${tab}` : tab === 'memes' ? 'Search memes' : tab === 'clips' ? 'Search clips' : 'Search KLIPY'}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (tab === 'trending' && e.target.value) setTab('gifs');
          }}
          enterKeyHint="search"
          aria-label="Search reactions"
        />
      </label>
      <div className="media-tabs" role="tablist" aria-label="Kind">
        {TABS.filter((t) => enabled || t.id === 'favorites' || t.id === 'recent').map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {enabled && (
        <div className="media-chips" aria-label="Quick searches">
          {QUICK_SEARCHES.map((c) => (
            <button key={c.label} type="button" className={`chip ${needle === c.q ? 'on' : ''}`} onClick={() => quick(c.q)}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      {!enabled && (
        <p className="small muted">
          GIF, meme and clip search isn’t switched on for this app yet. The meme maker works, and anything you’ve saved shows here.
        </p>
      )}
      <ErrorNote error={error} />
      {!loading && shown.length === 0 && (
        <p className="small muted">
          {tab === 'favorites'
            ? 'Tap the ☆ on any GIF, meme or clip to keep it here.'
            : tab === 'recent'
              ? 'Things you send show up here.'
              : 'Nothing for that. Try another word.'}
        </p>
      )}
      <div className="gif-grid">
        {shown.map((g) => (
          <div key={g.kind + g.id} className={`media-tile ${g.kind}`}>
            <button
              type="button"
              className={`media-pick ${picked?.url === g.url ? 'on' : ''}`}
              aria-label={`Preview ${g.title || g.kind}`}
              onClick={() => setPicked({ ...g, query: local ? undefined : request(tab, q).q || undefined })}
            >
              <img src={g.previewUrl} alt={g.title || g.kind} loading="lazy" />
              {g.kind === 'clip' && (
                <span className="media-badge">
                  <Volume2 size={12} /> Clip
                </span>
              )}
            </button>
            <button type="button" className={`media-fav ${isFav(g) ? 'on' : ''}`} aria-label={isFav(g) ? 'Remove from favorites' : 'Add to favorites'} onClick={() => toggleFav(g)}>
              <Star size={15} fill={isFav(g) ? 'currentColor' : 'none'} />
            </button>
          </div>
        ))}
      </div>
      {!local && hasNext && (
        <button type="button" className="btn btn-ghost btn-small btn-block" disabled={loading} onClick={more}>
          {loading ? 'Loading…' : 'More'}
        </button>
      )}
      {enabled && <p className="tiny muted gif-credit">Powered by KLIPY</p>}
      {picked && (
        <div className="media-preview" role="dialog" aria-label="Send this?">
          <div className="media-preview-art">
            {picked.kind === 'clip' ? (
              <video src={picked.url} poster={picked.previewUrl} autoPlay loop playsInline controls />
            ) : (
              <img src={picked.url} alt={picked.title || picked.kind} />
            )}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setPicked(null)}>
              Cancel
            </button>
            <button type="button" className={`icon-btn media-fav-big ${isFav(picked) ? 'on' : ''}`} aria-label={isFav(picked) ? 'Remove from favorites' : 'Add to favorites'} onClick={() => toggleFav(picked)}>
              <Star size={18} fill={isFav(picked) ? 'currentColor' : 'none'} />
            </button>
            <button type="button" className="btn btn-primary grow" onClick={() => onPick(picked)}>
              <SendHorizontal size={17} /> Send
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
