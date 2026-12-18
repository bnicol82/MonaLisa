/**
 * Printable "posters": a board drawn at a fixed size, shrunk to fit the screen, with buttons to
 * share it as a picture, save the picture, or print it. Paper (light) suits printing; Night
 * (dark) suits sending in a group chat.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { Download, Moon, Printer, Share2, Sun } from 'lucide-react';
import { toBlob } from 'html-to-image';
import { useAction } from '../hooks';
import { useToast } from './Toast';
import { ErrorNote, Segmented } from './ui';
import { initials } from '../format';
import { teamGradient } from './ui';
import type { TeamSummary } from '../../shared/types';

export type PosterTheme = 'paper' | 'night';

const THEME_KEY = 'monalisa.posterTheme';
const readTheme = (): PosterTheme => (localStorage.getItem(THEME_KEY) === 'night' ? 'night' : 'paper');

export function usePosterTheme(): [PosterTheme, (t: PosterTheme) => void] {
  const [theme, setTheme] = useState<PosterTheme>(readTheme);
  return [
    theme,
    (t) => {
      localStorage.setItem(THEME_KEY, t);
      setTheme(t);
    },
  ];
}

/** Draws the poster as a PNG file. */
async function drawPoster(node: HTMLElement, fileName: string, theme: PosterTheme): Promise<File> {
  // Wait for fonts so text in the picture matches the screen.
  await document.fonts?.ready;
  const blob = await toBlob(node, {
    pixelRatio: 2,
    cacheBust: true,
    backgroundColor: theme === 'paper' ? '#ffffff' : '#0a0c15',
    // Pictures from other sites can't go into the image; skip them.
    filter: (el) => !(el instanceof HTMLImageElement && !el.src.startsWith(location.origin)),
  });
  if (!blob) throw new Error('Couldn’t draw the picture. Try again.');
  return new File([blob], fileName, { type: 'image/png' });
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Prints just the picture, fitted to one page (sideways for wide boards). */
function printPicture(file: File, wide: boolean): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(`<!doctype html><html><head><title>${file.name.replace(/</g, '')}</title><style>
      @page { size: ${wide ? 'landscape' : 'portrait'}; margin: 8mm; }
      html, body { margin: 0; padding: 0; background: #fff; }
      img { display: block; width: 100%; height: auto; max-height: 100vh; object-fit: contain; }
    </style></head><body><img alt="" src="${url}"></body></html>`);
    doc.close();
    const img = doc.querySelector('img')!;
    const go = () => {
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
        resolve();
      }, 1000);
    };
    if (img.complete) go();
    else img.onload = go;
  });
}

/**
 * A poster at its natural `width`, scaled down to fit the column, with share / save / print.
 * `children` is the poster itself (it gets the theme class from here).
 */
export function PosterFrame({
  width,
  fileName,
  title,
  wide = true,
  children,
}: {
  width: number;
  fileName: string;
  title: string;
  /** Print sideways. */
  wide?: boolean;
  children: (theme: PosterTheme) => React.ReactNode;
}) {
  const [theme, setTheme] = usePosterTheme();
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 0 });
  /** Tapped open at full size (scrolls sideways). */
  const [full, setFull] = useState(false);
  const action = useAction();
  const toast = useToast();
  const safeName = `${fileName}.png`.replace(/[^\w .-]+/g, '');

  useLayoutEffect(() => {
    const measure = () => {
      if (!outer.current || !inner.current) return;
      const scale = Math.min(1, outer.current.clientWidth / width);
      setFit({ scale, height: inner.current.offsetHeight * scale });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (outer.current) ro.observe(outer.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [width]);

  const picture = () => drawPoster(inner.current!.firstElementChild as HTMLElement, safeName, theme);

  const share = () =>
    action.run(async () => {
      const file = await picture();
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title });
        } catch (e) {
          if ((e as Error).name !== 'AbortError') throw e;
        }
        return;
      }
      download(file);
      toast('Saved the picture.', '🖼️');
    });

  return (
    <div className="stack-sm">
      <div className="poster-tools">
        <Segmented<PosterTheme>
          label="Picture style"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'paper', label: <><Sun size={14} /> Paper</> },
            { value: 'night', label: <><Moon size={14} /> Night</> },
          ]}
        />
        <span className="grow" />
        <button className="icon-btn" aria-label="Print" title="Print" disabled={action.busy} onClick={() => void action.run(async () => printPicture(await picture(), wide))}>
          <Printer size={18} />
        </button>
        <button
          className="icon-btn"
          aria-label="Save picture"
          title="Save picture"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              download(await picture());
              toast('Saved the picture.', '🖼️');
            })
          }
        >
          <Download size={18} />
        </button>
        <button className="btn btn-primary btn-small" disabled={action.busy} onClick={() => void share()}>
          <Share2 size={16} /> {action.busy ? 'Painting…' : 'Share'}
        </button>
      </div>
      <ErrorNote error={action.error} />
      <div
        ref={outer}
        className={`poster-outer ${full ? 'full' : ''}`}
        style={{ height: full ? undefined : fit.height || undefined }}
        role="button"
        tabIndex={0}
        aria-label={full ? 'Shrink to fit' : 'Show full size'}
        onClick={() => setFull(!full)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setFull(!full)}
      >
        <div ref={inner} className="poster-inner" style={{ width, transform: full ? undefined : `scale(${fit.scale})` }}>
          {children(theme)}
        </div>
      </div>
      {fit.scale < 1 && <p className="tiny muted center">{full ? 'Scroll sideways · tap to shrink it back' : 'Tap the board to see it full size'}</p>}
    </div>
  );
}

/** A team's logo for a poster: emoji, uploaded photo, or initials (Sleeper avatars can't be drawn). */
export function PosterAvatar({ team, size = 28 }: { team: TeamSummary; size?: number }) {
  const box = { width: size, height: size, background: teamGradient(team), fontSize: size * (team.logo === 'emoji' ? 0.56 : 0.38) };
  if (team.logo === 'photo' && team.photoUrl) return <img className="poster-avatar" src={team.photoUrl} alt="" width={size} height={size} />;
  return (
    <span className="poster-avatar" style={box}>
      {team.logo === 'emoji' && team.emoji ? team.emoji : initials(team.name)}
    </span>
  );
}
