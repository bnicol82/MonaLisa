/**
 * GIF search for chat, through GIPHY. Set GIPHY_API_KEY (a free key from developers.giphy.com)
 * to turn it on; without it the GIF button is hidden. Searches go through the server so the
 * key stays private, and messages keep only GIPHY image links.
 */
import { HttpError } from './errors.js';
import { isGiphyUrl } from '../shared/chat.js';
import type { GifSearchResult } from '../shared/types.js';

export interface GifSearch {
  search(query: string): Promise<GifSearchResult>;
}

interface GiphyImage {
  url?: string;
  width?: string;
  height?: string;
}

interface GiphyItem {
  id: string;
  title?: string;
  images?: { fixed_width?: GiphyImage; fixed_width_small?: GiphyImage; downsized?: GiphyImage };
}

export function giphyFromEnv(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): GifSearch | null {
  const key = env.GIPHY_API_KEY?.trim();
  if (!key) return null;
  const memo = new Map<string, { at: number; value: GifSearchResult }>();
  return {
    async search(query) {
      const q = query.trim().slice(0, 50).toLowerCase();
      const hit = memo.get(q);
      if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
      const url = q
        ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13&lang=en`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(key)}&limit=24&rating=pg-13`;
      let res: Response;
      try {
        res = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
      } catch {
        throw new HttpError(503, 'GIF search isn’t answering right now.');
      }
      if (!res.ok) throw new HttpError(503, 'GIF search isn’t answering right now.');
      const data = (await res.json()) as { data?: GiphyItem[] };
      const gifs = (data.data ?? []).flatMap((g) => {
        const full = g.images?.fixed_width ?? g.images?.downsized;
        const small = g.images?.fixed_width_small ?? full;
        if (!full?.url || !small?.url || !isGiphyUrl(full.url) || !isGiphyUrl(small.url)) return [];
        return [
          {
            id: g.id,
            url: full.url,
            previewUrl: small.url,
            width: Number(full.width) || 200,
            height: Number(full.height) || 200,
            title: (g.title ?? '').slice(0, 120),
          },
        ];
      });
      const value = { gifs };
      if (memo.size > 200) memo.clear();
      memo.set(q, { at: Date.now(), value });
      return value;
    },
  };
}
