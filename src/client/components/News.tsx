import { useState } from 'react';
import { ExternalLink, PlayCircle } from 'lucide-react';
import { useApi } from '../hooks';
import { fmtAgo } from '../format';
import type { NewsFeed, NewsItem } from '../../shared/types';

/** ESPN headlines for a player or team, loaded when shown. */
export function NewsList({ path, limit = 8, empty = 'No recent ESPN news.' }: { path: string | null; limit?: number; empty?: string }) {
  const news = useApi<NewsFeed>(path);
  if (news.error) return <p className="small faint">Couldn’t load ESPN news right now.</p>;
  if (!news.data) return <p className="small faint">Loading ESPN news…</p>;
  const items = news.data.items.slice(0, limit);
  return (
    <div className="stack-sm">
      {items.length === 0 ? (
        <p className="small faint">{empty}</p>
      ) : (
        <ul className="news-list">
          {items.map((item) => (
            <NewsRow key={item.id} item={item} />
          ))}
        </ul>
      )}
      <p className="tiny faint news-credit">
        Headlines from ESPN{items.some((i) => i.kind === 'note') ? ' · fantasy notes by RotoWire' : ''}
        {news.data.moreUrl && (
          <>
            {' · '}
            <a href={news.data.moreUrl} target="_blank" rel="noreferrer">
              More on ESPN <ExternalLink size={11} />
            </a>
          </>
        )}
      </p>
    </div>
  );
}

function NewsRow({ item }: { item: NewsItem }) {
  const [open, setOpen] = useState(false);
  const [thumb, setThumb] = useState(item.image != null);
  const head = item.url ? (
    <a className="news-head" href={item.url} target="_blank" rel="noreferrer">
      {item.headline}
    </a>
  ) : (
    <strong className="news-head">{item.headline}</strong>
  );
  return (
    <li className={`news-item k-${item.kind}`}>
      <div className="grow stack-sm" style={{ gap: 4, minWidth: 0 }}>
        <span className="news-meta">
          <span className="news-kind">{item.label}</span> · {fmtAgo(Date.parse(item.published))}
        </span>
        {head}
        {item.summary &&
          (item.kind === 'note' ? (
            <button type="button" className={`news-sum ${open ? '' : 'clamp'}`} onClick={() => setOpen(!open)} aria-expanded={open}>
              {item.summary}
            </button>
          ) : (
            <p className="news-sum clamp">{item.summary}</p>
          ))}
      </div>
      {thumb && item.image && (
        <a className="news-thumb" href={item.url ?? undefined} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true">
          <img src={item.image} alt="" loading="lazy" onError={() => setThumb(false)} />
          {item.kind === 'video' && <PlayCircle size={20} />}
        </a>
      )}
    </li>
  );
}
