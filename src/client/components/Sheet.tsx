import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/** Pull this far (px), or flick this fast (px/ms), to close. */
const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 0.5;

/**
 * A bottom sheet on phones and a centered dialog on wide screens. Swipe it down to close: from
 * the top bar (grip and title, which stay put while the content scrolls) at any time, or from
 * anywhere once the content is scrolled to the top.
 */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  useEffect(() => {
    const sheet = panel.current;
    if (!open || !sheet) return;
    return swipeToClose(sheet, backdrop.current, () => closeRef.current());
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="sheet-backdrop" ref={backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        ref={panel}
        tabIndex={-1}
      >
        <div className="sheet-top">
          <div className="sheet-grip" />
          {title != null ? (
            <div className="sheet-head">
              <h2 className="grow">{title}</h2>
              <button className="icon-btn sm" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
          ) : (
            <button className="icon-btn sm sheet-x" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Lets a downward pull drag the sheet; past the threshold it slides away and closes. */
function swipeToClose(sheet: HTMLElement, backdrop: HTMLElement | null, close: () => void): () => void {
  let mode: 'idle' | 'pending' | 'drag' | 'native' = 'idle';
  let fromHandle = false;
  let startX = 0;
  let startY = 0;
  let lastY = 0;
  let lastT = 0;
  let velocity = 0;
  let closing = false;

  const place = (dy: number, animate: boolean) => {
    sheet.style.transition = animate ? 'transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    sheet.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
    if (backdrop) {
      // Fade the dimming behind the sheet (not the sheet itself) as it slides down.
      const fade = Math.max(0.15, 1 - dy / Math.max(sheet.offsetHeight, 1));
      backdrop.style.transition = animate ? 'background-color 0.24s' : 'none';
      backdrop.style.backgroundColor = dy > 0 ? `rgba(4, 5, 10, ${(0.62 * fade).toFixed(3)})` : '';
    }
  };

  const onStart = (e: TouchEvent) => {
    if (closing || e.touches.length !== 1) {
      mode = 'idle';
      return;
    }
    const t = e.touches[0]!;
    startX = t.clientX;
    startY = lastY = t.clientY;
    lastT = e.timeStamp;
    velocity = 0;
    fromHandle = (e.target as Element).closest('.sheet-top') != null;
    mode = 'pending';
  };

  const onMove = (e: TouchEvent) => {
    if (mode === 'idle' || mode === 'native') return;
    const t = e.touches[0]!;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (mode === 'pending') {
      if (dx === 0 && dy === 0) return;
      // Sideways swipes (tables, tabs) and upward scrolls stay native, as do pulls while the
      // content is scrolled down (that scrolls it back up first).
      const atTop = sheet.scrollTop <= 0;
      if (Math.abs(dx) > Math.abs(dy) || dy < 0 || (!fromHandle && !atTop) || !e.cancelable) {
        mode = 'native';
        return;
      }
      mode = 'drag';
    }
    if (e.cancelable) e.preventDefault();
    if (e.timeStamp > lastT) velocity = (t.clientY - lastY) / (e.timeStamp - lastT);
    lastY = t.clientY;
    lastT = e.timeStamp;
    place(Math.max(0, dy), false);
  };

  const onEnd = () => {
    if (mode !== 'drag') {
      mode = 'idle';
      return;
    }
    mode = 'idle';
    const dy = lastY - startY;
    if (dy > CLOSE_DISTANCE || (dy > 30 && velocity > CLOSE_VELOCITY)) {
      closing = true;
      place(sheet.offsetHeight + 40, true);
      window.setTimeout(close, 220);
    } else {
      place(0, true);
    }
  };

  sheet.addEventListener('touchstart', onStart, { passive: true });
  sheet.addEventListener('touchmove', onMove, { passive: false });
  sheet.addEventListener('touchend', onEnd);
  sheet.addEventListener('touchcancel', onEnd);
  return () => {
    sheet.removeEventListener('touchstart', onStart);
    sheet.removeEventListener('touchmove', onMove);
    sheet.removeEventListener('touchend', onEnd);
    sheet.removeEventListener('touchcancel', onEnd);
  };
}
