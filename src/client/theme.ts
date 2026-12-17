import { APP_THEMES, DEFAULT_THEME, appTheme } from '../shared/profile';

/**
 * The app's look is a personal choice, saved on this device: accent colors (a theme) and
 * dark or light mode. Light mode is also used while printing, to save ink.
 */
const KEY = 'monalisa:theme';
const MODE_KEY = 'monalisa:mode';

export type Mode = 'dark' | 'light';

export function savedTheme(): string {
  try {
    return appTheme(localStorage.getItem(KEY)).id;
  } catch {
    return DEFAULT_THEME;
  }
}

export function savedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};
const rgba = (hex: string, alpha: number) => `rgba(${rgbOf(hex).join(', ')}, ${alpha})`;

/** Relative luminance (WCAG). */
const luminance = ([r, g, b]: readonly number[]) => {
  const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
};

/** Darken a color until it reads on a white page (for text and thin marks in light mode). */
function ink(hex: string, maxLuminance = 0.22): string {
  let rgb = [...rgbOf(hex)];
  for (let i = 0; i < 20 && luminance(rgb) > maxLuminance; i++) rgb = rgb.map((c) => Math.round(c * 0.9));
  return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const mode = (): Mode => (document.documentElement.dataset.mode === 'light' ? 'light' : 'dark');

/** Repaint the accent colors (gradients, glow, highlight color) for a theme, in the current mode. */
export function applyTheme(id: string): void {
  const theme = appTheme(id);
  const root = document.documentElement.style;
  const props = ['--grad', '--grad-soft', '--grad-ink', '--glow', '--accent'];
  for (const p of props) root.removeProperty(p);
  if (theme.id === DEFAULT_THEME) return; // styles.css has the default colors for both modes
  const [a, b, c, d] = theme.stops;
  const light = mode() === 'light';
  root.setProperty('--grad', `linear-gradient(115deg, ${a} 0%, ${b} 38%, ${c} 64%, ${d} 100%)`);
  root.setProperty('--grad-soft', `linear-gradient(115deg, ${rgba(a, 0.16)}, ${rgba(c, 0.14)} 55%, ${rgba(d, 0.18)})`);
  root.setProperty('--glow', `0 10px 40px -12px ${rgba(theme.accent, light ? 0.35 : 0.55)}`);
  root.setProperty('--accent', light ? ink(theme.accent, 0.2) : theme.accent);
  if (light) root.setProperty('--grad-ink', `linear-gradient(115deg, ${[a, b, c, d].map((s) => ink(s)).join(', ')})`);
}

export function saveTheme(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Private mode: the theme still applies until the page is closed.
  }
  applyTheme(id);
}

const BAR_COLORS: Record<Mode, string> = { dark: '#0a0c15', light: '#f3f4f8' };

/** Switch dark or light mode now (the theme's accents are recomputed for it). */
export function applyMode(next: Mode): void {
  const el = document.documentElement;
  if (next === 'light') el.dataset.mode = 'light';
  else delete el.dataset.mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLORS[next]);
  applyTheme(savedTheme());
}

export function saveMode(next: Mode): void {
  try {
    localStorage.setItem(MODE_KEY, next);
  } catch {
    // Private mode: applies until the page is closed.
  }
  applyMode(next);
}

/** Print in light mode, whatever the screen uses, then put the screen back. */
export function printInLight(): void {
  window.addEventListener('beforeprint', () => {
    if (mode() === 'dark') applyMode('light');
  });
  window.addEventListener('afterprint', () => applyMode(savedMode()));
}

export { APP_THEMES };
