/** Small moments of delight: confetti, haptics and studio-themed copy. */
import confetti from 'canvas-confetti';

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const COLORS = ['#ffc94d', '#ff8a5b', '#ff5d73', '#8d7bff', '#2fe3a8'];

export function celebrate(kind: 'small' | 'big' = 'small'): void {
  if (reduceMotion()) return;
  if (kind === 'small') {
    void confetti({ particleCount: 70, spread: 70, startVelocity: 38, origin: { y: 0.7 }, colors: COLORS, scalar: 0.9 });
    return;
  }
  const end = Date.now() + 900;
  const frame = () => {
    void confetti({ particleCount: 6, angle: 60, spread: 60, origin: { x: 0, y: 0.75 }, colors: COLORS });
    void confetti({ particleCount: 6, angle: 120, spread: 60, origin: { x: 1, y: 0.75 }, colors: COLORS });
    if (Date.now() < end) requestAnimationFrame(frame);
  };
  frame();
}

export function buzz(pattern: number | number[] = 40): void {
  navigator.vibrate?.(pattern);
}

const LOADING = [
  'Mixing paints…',
  'Stretching the canvas…',
  'Consulting Leonardo…',
  'Polishing the frame…',
  'Checking the light…',
  'Tallying brushstrokes…',
];
export function loadingLine(): string {
  return LOADING[Math.floor(Math.random() * LOADING.length)];
}

export const QUICK_CHAT = ['🔥🔥🔥', 'GG', 'Lineup locked 🔒', 'That’s a forgery 🖼️', 'Bow to the masterpiece 👑', 'Pain. 😭'];
