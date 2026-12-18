/**
 * Draft-night announcements, the way the NFL commissioner reads them from the podium:
 * "With the 5th pick in the 2026 Family Affairs Draft, the Sfumatos select Lamar Jackson,
 * quarterback, Baltimore Ravens."
 */
import { nflTeamName } from './nfl.js';

const ORDINAL_WORDS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** "first" … "tenth", then "11th", "22nd", "33rd". */
export function ordinal(n: number): string {
  if (n >= 1 && n <= ORDINAL_WORDS.length) return ORDINAL_WORDS[n - 1]!;
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

const POSITION_WORDS: Record<string, string> = {
  QB: 'quarterback',
  RB: 'running back',
  WR: 'wide receiver',
  TE: 'tight end',
  K: 'kicker',
  DEF: 'defense',
};

/** "2026 Family Affairs Draft" (without doubling a year or "Draft" already in the name). */
export function draftName(season: number, leagueName: string): string {
  let name = leagueName.trim();
  if (!name.includes(String(season))) name = `${season} ${name}`;
  if (!/\bdraft$/i.test(name)) name = `${name} Draft`;
  return name;
}

export interface PickAnnouncement {
  /** "With the 5th pick in the 2026 Family Affairs Draft," */
  lead: string;
  /** "The Smiling Sfumatos select" */
  team: string;
  verb: 'select' | 'selects';
  /** "Lamar Jackson" (or "the Baltimore Ravens defense") */
  player: string;
  /** "quarterback, Baltimore Ravens" (empty for a defense) */
  detail: string;
  /** The last pick of the draft, or a pick the app made when the clock ran out. */
  tag: 'Mr. Irrelevant' | 'Auto pick' | null;
  /** The whole sentence, for reading out loud. */
  text: string;
}

export function pickAnnouncement(input: {
  pickNo: number;
  totalPicks: number;
  season: number;
  leagueName: string;
  teamName: string;
  player: { name: string; position: string; team: string | null } | null;
  auto?: boolean;
}): PickAnnouncement {
  const last = input.pickNo === input.totalPicks && input.totalPicks > 1;
  const which = last ? 'final' : ordinal(input.pickNo);
  const lead = `With the ${which} pick in the ${draftName(input.season, input.leagueName)},`;
  const team = input.teamName.trim() || 'the next team';
  // "The Sfumatos select", "Bar None selects" (team names that sound plural take the plural).
  const verb: PickAnnouncement['verb'] = /s$/i.test(team) ? 'select' : 'selects';
  const p = input.player;
  const nflTeam = p?.team ? nflTeamName(p.team, true) : '';
  let player: string;
  let detail: string;
  if (!p) {
    player = 'a player';
    detail = '';
  } else if (p.position === 'DEF') {
    player = `the ${nflTeam || p.name} defense`;
    detail = '';
  } else {
    player = p.name;
    detail = [POSITION_WORDS[p.position] ?? p.position, nflTeam || 'free agent'].join(', ');
  }
  const tag = last ? 'Mr. Irrelevant' : input.auto ? 'Auto pick' : null;
  const text = `${lead} ${team} ${verb} ${player}${detail ? `, ${detail}` : ''}.`;
  return { lead, team, verb, player, detail, tag, text };
}
