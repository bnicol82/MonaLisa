import { useEffect, useRef } from 'react';

/** Things a sideways swipe belongs to instead of the tab bar. */
const OWN_SWIPE = 'input, textarea, select, [contenteditable="true"], .sheet-backdrop, [data-no-swipe]';

/** The sideways scrollers around `el` (a row of chips, a week strip), with where each was scrolled to. */
function sidewaysScrollers(el: Element | null): { el: Element; left: number }[] {
  const out: { el: Element; left: number }[] = [];
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth <= n.clientWidth + 1) continue;
    const overflow = getComputedStyle(n).overflowX;
    if (overflow === 'auto' || overflow === 'scroll') out.push({ el: n, left: n.scrollLeft });
  }
  return out;
}

/** The swipe belongs to a scroller if it moved, or could still move that way when the touch began. */
function scrollerTakesIt(scrollers: { el: Element; left: number }[], dx: number): boolean {
  return scrollers.some(({ el, left }) => {
    if (Math.abs(el.scrollLeft - left) > 1) return true;
    const atStart = left <= 1;
    const atEnd = left + el.clientWidth >= el.scrollWidth - 1;
    // Swiping left scrolls the content on toward its end.
    return dx < 0 ? !atEnd : !atStart;
  });
}

/**
 * Swipe left or right anywhere on the page to go to the next or previous tab. Ignores swipes
 * that start at the screen edge (the browser's back gesture), on text fields and sliders, in
 * sheets, and on rows that scroll sideways themselves (until they reach their end).
 */
export function useTabSwipe(onSwipe: (dir: 'next' | 'prev') => void, enabled = true): void {
  const cb = useRef(onSwipe);
  cb.current = onSwipe;
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; t: number; scrollers: { el: Element; left: number }[] } | null = null;
    const down = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        start = null;
        return;
      }
      const t = e.touches[0]!;
      const edge = 24;
      if (t.clientX < edge || t.clientX > window.innerWidth - edge) {
        start = null;
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(OWN_SWIPE) || document.querySelector('.sheet-backdrop')) {
        start = null;
        return;
      }
      start = { x: t.clientX, y: t.clientY, t: Date.now(), scrollers: sidewaysScrollers(target) };
    };
    const up = (e: TouchEvent) => {
      const s = start;
      start = null;
      if (!s || e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0]!;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - s.t > 700) return;
      if (scrollerTakesIt(s.scrollers, dx)) return;
      if (window.getSelection()?.toString()) return;
      cb.current(dx < 0 ? 'next' : 'prev');
    };
    const cancel = () => {
      start = null;
    };
    document.addEventListener('touchstart', down, { passive: true });
    document.addEventListener('touchend', up, { passive: true });
    document.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', down);
      document.removeEventListener('touchend', up);
      document.removeEventListener('touchcancel', cancel);
    };
  }, [enabled]);
}
