/**
 * Rest-risk and bye notes for players whose NFL team has its playoff seed sorted out. These are
 * labels only: projections, rankings and autopick don't change.
 *
 * - A team that clinched its conference's #1 seed before Week 18 has nothing left to play for,
 *   so its starters may rest that week.
 * - The #1 seed skips the Wild Card round: no game that week. Before the seed is clinched it's
 *   "for now".
 */
import { nflTeamName } from './nfl.js';
import type { NflPhase, PlayoffMark } from './standings.js';

export const REST_WEEK = 18;
export const WILD_CARD_WEEK = 19;

export interface SeedNote {
  team: string;
  /** Starters may rest in Week 18. */
  rest: boolean;
  /** No Wild Card game: 'clinched' once the #1 seed is locked, 'likely' while it's only the current seed. */
  bye: 'clinched' | 'likely' | null;
  /** One sentence for the player card. */
  text: string;
}

export function seedNote(
  team: string | null | undefined,
  nfl: { phase: NflPhase; marks: Record<string, PlayoffMark> } | null | undefined,
  /** The first week whose lineups can still change (null after the Super Bowl). */
  currentWeek: number | null,
): SeedNote | null {
  if (!team || !nfl || nfl.phase === 'done' || currentWeek == null || currentWeek > WILD_CARD_WEEK) return null;
  const mark = nfl.marks[team];
  if (!mark) return null;
  const regular = nfl.phase === 'regular';
  const rest = regular && mark.clinch === '*' && currentWeek <= REST_WEEK;
  const bye = mark.seed === 1 ? (!regular || mark.clinch === '*' ? 'clinched' : 'likely') : null;
  if (!rest && !bye) return null;
  const name = nflTeamName(team) ?? team;
  const text = rest
    ? `${name} clinched the ${mark.conference} #1 seed: starters may rest in Week 18, and they skip the Wild Card round (no game that week).`
    : bye === 'clinched'
      ? `${name} has the ${mark.conference} #1 seed: no game in the Wild Card round, then they host in the Divisional round.`
      : `${name} is the ${mark.conference} #1 seed for now. If it holds, they skip the Wild Card round (no game that week).`;
  return { team, rest, bye, text };
}

/** The short chip for a lineup row in `week`, or null when the note doesn't apply that week. */
export function seedChip(note: SeedNote | null, week: number): { text: string; title: string; strong: boolean } | null {
  if (!note) return null;
  if (week === REST_WEEK && note.rest) return { text: '😴 May rest', title: note.text, strong: false };
  if (week === WILD_CARD_WEEK && note.bye) return { text: note.bye === 'clinched' ? '🛋 WC bye' : '🛋 WC bye?', title: note.text, strong: note.bye === 'clinched' };
  return null;
}

/**
 * Lineup check lines for starters in `week`. A clinched bye is only reported while that week's
 * schedule isn't out (once it is, the regular "doesn't play this week" check covers it).
 */
export function seedWarnings(
  starters: readonly { id: string; name: string; team: string | null }[],
  noteFor: (team: string | null) => SeedNote | null,
  week: number,
  scheduleKnown: boolean,
): { playerId: string; message: string; severity: 'high' | 'low' }[] {
  const out: { playerId: string; message: string; severity: 'high' | 'low' }[] = [];
  for (const p of starters) {
    const note = noteFor(p.team);
    if (!note) continue;
    if (week === REST_WEEK && note.rest) {
      out.push({ playerId: p.id, message: `${p.name} may rest: ${p.team} clinched the #1 seed`, severity: 'low' });
    } else if (week === WILD_CARD_WEEK && note.bye && !scheduleKnown) {
      out.push(
        note.bye === 'clinched'
          ? { playerId: p.id, message: `${p.name} has no game: ${p.team} has the Wild Card bye`, severity: 'high' }
          : { playerId: p.id, message: `${p.name} may have no game: ${p.team} is the #1 seed for now (Wild Card bye)`, severity: 'low' },
      );
    }
  }
  return out;
}
