/** Chat extras shared by the server and the app: @mentions, polls and GIFs. */

/** A mention in a stored message: <@12> for a team, <@all> for the whole league. */
export const MENTION_RE = /<@(\d+|all)>/g;

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_OPTION_MAX = 60;

/** Team ids mentioned in a message, or 'all' for <@all>. Only ids in `validIds` count. */
export function mentionedTeams(body: string, validIds: readonly number[]): number[] | 'all' {
  const ids = new Set<number>();
  for (const m of body.matchAll(MENTION_RE)) {
    if (m[1] === 'all') return 'all';
    const id = Number(m[1]);
    if (validIds.includes(id)) ids.add(id);
  }
  return [...ids];
}

/** Split text into plain parts and mentions, for drawing it. */
export function splitMentions(body: string): ({ text: string } | { mention: number | 'all' })[] {
  const parts: ({ text: string } | { mention: number | 'all' })[] = [];
  let last = 0;
  for (const m of body.matchAll(MENTION_RE)) {
    if (m.index! > last) parts.push({ text: body.slice(last, m.index) });
    parts.push({ mention: m[1] === 'all' ? 'all' : Number(m[1]) });
    last = m.index! + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return parts;
}

/** Plain text for a notification: mentions become @Team Name. */
export function mentionsAsText(body: string, teamName: (id: number) => string | undefined): string {
  return body.replace(MENTION_RE, (_, id: string) => (id === 'all' ? '@league' : `@${teamName(Number(id)) ?? 'someone'}`));
}

/** Chat media comes only from KLIPY's own servers. */
export function isKlipyUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'klipy.com' || u.hostname.endsWith('.klipy.com'));
  } catch {
    return false;
  }
}


/** A meme made in the app's meme maker, stored with the league. */
export function chatImagePath(leagueId: string, imageId: number): string {
  return `/api/leagues/${leagueId}/chat-images/${imageId}`;
}

// ------------------------------------------------------------------ typing @mentions

export const LEAGUE_WORD = 'league';

/** "@Easels nice pick" → "<@12> nice pick". Typed names match whole team names, any case. */
export function encodeMentions(text: string, teams: readonly { id: number; name: string }[]): string {
  const byLength = [...teams].sort((a, b) => b.name.length - a.name.length);
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '@' && (i === 0 || /\s|\(/.test(text[i - 1]!))) {
      const rest = text.slice(i + 1);
      const team = byLength.find((t) => rest.toLowerCase().startsWith(t.name.toLowerCase()) && !/\w/.test(rest[t.name.length] ?? ''));
      if (team) {
        out += `<@${team.id}>`;
        i += 1 + team.name.length;
        continue;
      }
      if (rest.toLowerCase().startsWith(LEAGUE_WORD) && !/\w/.test(rest[LEAGUE_WORD.length] ?? '')) {
        out += '<@all>';
        i += 1 + LEAGUE_WORD.length;
        continue;
      }
    }
    out += text[i];
    i++;
  }
  return out;
}

/** The "@partial" being typed at the end of the message, if any. */
export function mentionQuery(text: string): string | null {
  const m = /(^|\s)@([^@\n]{0,30})$/.exec(text);
  return m ? m[2]! : null;
}

