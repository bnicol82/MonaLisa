/**
 * Team identity (logo and color, seen by the whole league) and personal app themes (per device).
 */

export interface TeamColor {
  id: string;
  label: string;
  /** Gradient stops, light to dark. */
  a: string;
  b: string;
}

export const TEAM_COLORS: readonly TeamColor[] = [
  { id: 'sunset', label: 'Sunset', a: '#ffb547', b: '#ff5d73' },
  { id: 'ember', label: 'Ember', a: '#ff9b3d', b: '#d9363e' },
  { id: 'crimson', label: 'Crimson', a: '#ff6b81', b: '#a4133c' },
  { id: 'rose', label: 'Rose', a: '#ff8fc0', b: '#d6336c' },
  { id: 'grape', label: 'Grape', a: '#c3a0ff', b: '#6c4ce0' },
  { id: 'midnight', label: 'Midnight', a: '#7f8cff', b: '#2b3590' },
  { id: 'ocean', label: 'Ocean', a: '#5fd0ff', b: '#2f5bea' },
  { id: 'teal', label: 'Teal', a: '#4fe6d6', b: '#0f8f8a' },
  { id: 'mint', label: 'Mint', a: '#6ff2bd', b: '#14a36b' },
  { id: 'lime', label: 'Lime', a: '#d4f46a', b: '#5aa312' },
  { id: 'gold', label: 'Gold', a: '#ffe08a', b: '#c98a1d' },
  { id: 'slate', label: 'Slate', a: '#b4bdd9', b: '#4b5472' },
];

export const teamColor = (id: string | null | undefined): TeamColor | undefined => TEAM_COLORS.find((c) => c.id === id);

/** Logos to pick from (any other single emoji works too). */
export const TEAM_EMOJIS: readonly string[] = [
  '🏈', '🎨', '🖼️', '👑', '🎩', '💎', '🔥', '⚡', '🌪️', '🌊', '☄️', '🚀',
  '🦁', '🐯', '🐺', '🦅', '🐻', '🦈', '🐉', '🐍', '🦂', '🐝', '🐐', '🦬',
  '💀', '👻', '🤖', '👽', '🥷', '🤠', '🧙', '🦄', '🍀', '🎯', '🍕', '🌮',
];

/** True for one emoji (with skin tones, joiners and flags), nothing else. */
export function isEmoji(text: string): boolean {
  const s = text.trim();
  if (!s || s.length > 16) return false;
  const segments = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)];
  return segments.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s);
}

/** What a team's logo is, as stored: auto (null), initials, Sleeper avatar, uploaded photo, or an emoji. */
export type LogoChoice = { kind: 'auto' } | { kind: 'initials' } | { kind: 'sleeper' } | { kind: 'photo' } | { kind: 'emoji'; emoji: string };

export function readLogo(raw: string | null | undefined): LogoChoice {
  if (raw === 'initials' || raw === 'sleeper' || raw === 'photo') return { kind: raw };
  if (raw?.startsWith('emoji:') && isEmoji(raw.slice(6))) return { kind: 'emoji', emoji: raw.slice(6) };
  return { kind: 'auto' };
}

export function writeLogo(logo: LogoChoice): string | null {
  return logo.kind === 'auto' ? null : logo.kind === 'emoji' ? `emoji:${logo.emoji.trim()}` : logo.kind;
}

// ------------------------------------------------------------- app themes (this device)

export interface AppTheme {
  id: string;
  label: string;
  /** Four gradient stops, and the accent color for links, tabs and highlights. */
  stops: [string, string, string, string];
  accent: string;
}

export const APP_THEMES: readonly AppTheme[] = [
  { id: 'masterpiece', label: 'Masterpiece', stops: ['#ffc94d', '#ff8a5b', '#ff5d73', '#8d7bff'], accent: '#ff5d73' },
  { id: 'ocean', label: 'Ocean', stops: ['#6be8ff', '#4fb8ff', '#5b7cff', '#8d7bff'], accent: '#4fb8ff' },
  { id: 'emerald', label: 'Emerald', stops: ['#d4f46a', '#5ef0b4', '#20c997', '#0fa3b1'], accent: '#2fe3a8' },
  { id: 'royal', label: 'Royal', stops: ['#ffc94d', '#d08cff', '#8d7bff', '#5b5bff'], accent: '#b38cff' },
  { id: 'ember', label: 'Ember', stops: ['#ffd166', '#ff8a3d', '#ff4d4d', '#c9184a'], accent: '#ff6b3d' },
  { id: 'rose', label: 'Rose', stops: ['#ffd6e8', '#ff8fc0', '#ff5d8f', '#b5179e'], accent: '#ff6fa5' },
  { id: 'gallery', label: 'Gallery', stops: ['#f2f3f9', '#c9cee0', '#959cb7', '#5b6280'], accent: '#c9cee0' },
];

export const DEFAULT_THEME = 'masterpiece';
export const appTheme = (id: string | null | undefined): AppTheme => APP_THEMES.find((t) => t.id === id) ?? APP_THEMES[0]!;
