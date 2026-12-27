export function fmtPoints(n: number | null | undefined): string {
  return n == null ? '–' : n.toFixed(2);
}

/** Points with one decimal, for tight spots like stat columns. */
export function fmtPts1(n: number | null | undefined): string {
  return n == null ? '–' : n.toFixed(1);
}

export function fmtDateTime(iso: string | null): string {
  if (!iso) return 'Not set';
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function fmtDay(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

/** "2d 4h", "3h 12m", "45m", "now" until `iso`. */
export function fmtCountdown(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return 'now';
  const m = Math.floor(ms / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${mm}m`;
  return `${Math.max(mm, 1)}m`;
}

/** <input type="datetime-local"> value for an ISO time, in the browser's zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function sleeperAvatar(avatar: string | null | undefined, large = false): string | null {
  return avatar ? `https://sleepercdn.com/avatars/${large ? '' : 'thumbs/'}${avatar}` : null;
}

export function playerHeadshot(id: string, position: string): string {
  return position === 'DEF' ? teamLogo(id) : `https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg`;
}

export function teamLogo(team: string): string {
  return `https://sleepercdn.com/images/team_logos/nfl/${team.toLowerCase()}.png`;
}

/** A stable pair of hues for a name, for avatars without a picture. */
export function nameHues(name: string): [number, number] {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360;
  return [a, (a + 40 + ((h >> 9) % 60)) % 360];
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}

/** 4664664 → "4.7M", 682504 → "683K". */
export function fmtCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

/** "just now", "12m ago", "3h ago", "2d ago". */
export function fmtAgo(epochMs: number, now = Date.now()): string {
  const s = Math.max(0, (now - epochMs) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

/** 70 → 5′10″ */
export function fmtHeight(inches: number): string {
  return `${Math.floor(inches / 12)}′${inches % 12}″`;
}

/** Seasons of NFL experience → "Rookie", "2nd season", "11th season". */
export function fmtSeason(yearsExp: number): string {
  if (yearsExp <= 0) return 'Rookie';
  const n = yearsExp + 1;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix} season`;
}
