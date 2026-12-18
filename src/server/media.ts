/**
 * Chat media (GIFs, memes, clips and stickers) from KLIPY. Set KLIPY_API_KEY (from
 * partner.klipy.com) to turn it on; without it only the meme maker is offered. Searches go
 * through the server so the key stays private. KLIPY gets an anonymous id per member (a hash),
 * never a name, and is told when an item is sent (their "share" call), as their API asks.
 */
import { createHash } from 'node:crypto';
import { HttpError } from './errors.js';
import { isKlipyUrl } from '../shared/chat.js';
import type { MediaKind, MediaItem, MediaSearchResult } from '../shared/types.js';

export type KlipyKind = Exclude<MediaKind, 'custom'>;
export const KLIPY_KINDS: readonly KlipyKind[] = ['gif', 'meme', 'clip', 'sticker'];

export interface MediaSearch {
  /** Trending when `query` is empty. */
  search(kind: KlipyKind, query: string, opts?: { page?: number; customerId?: string }): Promise<MediaSearchResult>;
  /** Tell KLIPY an item was sent (best effort; never throws). */
  share(kind: KlipyKind, slug: string, opts?: { customerId?: string; query?: string }): Promise<void>;
}

/** An anonymous, stable id for KLIPY's per-user features (no personal details leave the app). */
export function klipyCustomerId(who: string): string {
  return 'ml-' + createHash('sha256').update(`monalisa-klipy:${who}`).digest('hex').slice(0, 24);
}

const ENDPOINT: Record<KlipyKind, string> = { gif: 'gifs', meme: 'memes', clip: 'clips', sticker: 'stickers' };
const PER_PAGE = 24;

interface KlipyFile {
  url?: string;
  width?: number;
  height?: number;
}
interface KlipyItem {
  id?: number | string;
  slug?: string;
  title?: string;
  type?: string;
  /** Sizes (hd, md, sm, xs) → formats → file. Clips instead have format → url, with sizes in file_meta. */
  file?: Record<string, Record<string, KlipyFile> | string>;
  file_meta?: Record<string, KlipyFile>;
}

function first(files: Record<string, KlipyFile> | undefined, formats: string[]): KlipyFile | null {
  if (!files) return null;
  for (const f of formats) if (files[f]?.url) return files[f]!;
  return null;
}

/** One KLIPY item → what the app shows and stores, or null if it can't be used. */
export function fromKlipy(kind: KlipyKind, item: KlipyItem): MediaItem | null {
  if (!item.slug || !item.file || (item.type && item.type === 'ad')) return null;
  const title = (item.title ?? '').slice(0, 120);
  let full: KlipyFile | null = null;
  let preview: KlipyFile | null = null;
  if (typeof item.file.mp4 === 'string' || item.file_meta) {
    // Clip shape: { mp4: url, gif: url, webp: url } with sizes in file_meta.
    const flat: Record<string, KlipyFile> = {};
    for (const [format, url] of Object.entries(item.file)) {
      if (typeof url === 'string') flat[format] = { url, ...(item.file_meta?.[format] ?? {}) };
    }
    full = kind === 'clip' ? first(flat, ['mp4']) : first(flat, ['webp', 'gif', 'png', 'jpg']);
    preview = first(flat, ['webp', 'gif', 'jpg', 'png']);
    if (full && !full.width) full = { ...full, ...(preview ?? {}), url: full.url };
  } else {
    const size = (s: string) => (typeof item.file![s] === 'object' ? (item.file![s] as Record<string, KlipyFile>) : undefined);
    const formats = kind === 'clip' ? ['mp4'] : kind === 'meme' ? ['webp', 'png', 'jpg'] : ['webp', 'gif'];
    full = first(size('md'), formats) ?? first(size('hd'), formats) ?? first(size('sm'), formats);
    preview = first(size('sm'), ['webp', 'gif', 'png', 'jpg']) ?? first(size('xs'), ['webp', 'gif', 'png', 'jpg']) ?? full;
  }
  if (!full?.url || !preview?.url || !isKlipyUrl(full.url) || !isKlipyUrl(preview.url)) return null;
  const width = Math.round(Number(full.width ?? preview.width) || 0);
  const height = Math.round(Number(full.height ?? preview.height) || 0);
  return {
    id: item.slug,
    kind,
    url: full.url,
    previewUrl: preview.url,
    width: width > 0 ? Math.min(width, 2000) : 300,
    height: height > 0 ? Math.min(height, 2000) : 300,
    title,
  };
}

export function klipyFromEnv(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): MediaSearch | null {
  const key = env.KLIPY_API_KEY?.trim();
  if (!key) return null;
  const base = `https://api.klipy.com/api/v1/${encodeURIComponent(key)}`;
  const memo = new Map<string, { at: number; value: MediaSearchResult }>();
  return {
    async search(kind, query, opts = {}) {
      const q = query.trim().slice(0, 60).toLowerCase();
      const page = Math.max(1, Math.min(50, Math.floor(opts.page ?? 1)));
      const cacheKey = `${kind}|${q}|${page}`;
      const hit = memo.get(cacheKey);
      if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
      const params = new URLSearchParams({ page: String(page), per_page: String(PER_PAGE) });
      if (q) params.set('q', q);
      if (opts.customerId) params.set('customer_id', opts.customerId);
      const url = `${base}/${ENDPOINT[kind]}/${q ? 'search' : 'trending'}?${params}`;
      let res: Response;
      try {
        res = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
      } catch {
        throw new HttpError(503, 'GIF search isn’t answering right now.');
      }
      if (!res.ok) throw new HttpError(503, 'GIF search isn’t answering right now.');
      const body = (await res.json()) as { data?: { data?: KlipyItem[]; has_next?: boolean; current_page?: number } };
      const items = (body.data?.data ?? []).flatMap((it) => fromKlipy(kind, it) ?? []);
      const value: MediaSearchResult = { items, hasNext: Boolean(body.data?.has_next), page };
      if (memo.size > 300) memo.clear();
      memo.set(cacheKey, { at: Date.now(), value });
      return value;
    },
    async share(kind, slug, opts = {}) {
      const params = new URLSearchParams();
      if (opts.customerId) params.set('customer_id', opts.customerId);
      if (opts.query) params.set('q', opts.query.slice(0, 60));
      try {
        await fetchImpl(`${base}/${ENDPOINT[kind]}/share/${encodeURIComponent(slug)}?${params}`, {
          method: 'POST',
          signal: AbortSignal.timeout(4000),
        });
      } catch {
        // Best effort.
      }
    },
  };
}
