import { APP_THEMES, DEFAULT_THEME, appTheme } from '../shared/profile';

/** The app's accent colors are a personal choice, saved on this device. */
const KEY = 'monalisa:theme';

export function savedTheme(): string {
  try {
    return appTheme(localStorage.getItem(KEY)).id;
  } catch {
    return DEFAULT_THEME;
  }
}

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/** Repaint the accent colors (gradients, glow, highlight color) for a theme. */
export function applyTheme(id: string): void {
  const theme = appTheme(id);
  const root = document.documentElement.style;
  const props = ['--grad', '--grad-soft', '--glow', '--accent'];
  if (theme.id === DEFAULT_THEME) {
    for (const p of props) root.removeProperty(p);
    return;
  }
  const [a, b, c, d] = theme.stops;
  root.setProperty('--grad', `linear-gradient(115deg, ${a} 0%, ${b} 38%, ${c} 64%, ${d} 100%)`);
  root.setProperty('--grad-soft', `linear-gradient(115deg, ${rgba(a, 0.16)}, ${rgba(c, 0.14)} 55%, ${rgba(d, 0.18)})`);
  root.setProperty('--glow', `0 10px 40px -12px ${rgba(theme.accent, 0.55)}`);
  root.setProperty('--accent', theme.accent);
}

export function saveTheme(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Private mode: the theme still applies until the page is closed.
  }
  applyTheme(id);
}

export { APP_THEMES };
