/**
 * NFL week numbering used throughout Mona Lisa.
 *
 * Weeks 1–18 are the regular season. The postseason continues the count:
 * 19 = Wild Card, 20 = Divisional, 21 = Conference Championships, 22 = Super Bowl
 * (the Pro Bowl week has no games and is skipped). Sleeper numbers postseason
 * weeks separately (season_type "post", weeks 1–4), so `toSleeperWeek` maps them.
 */

export const REGULAR_SEASON_WEEKS = 18;
export const FIRST_WEEK = 1;
export const FINAL_WEEK = 22;
export const DEFAULT_START_WEEK = 16;

export type SeasonType = 'regular' | 'post';

interface PostseasonRound {
  week: number;
  sleeperWeek: number;
  label: string;
  short: string;
}

export const POSTSEASON_ROUNDS: readonly PostseasonRound[] = [
  { week: 19, sleeperWeek: 1, label: 'Wild Card', short: 'WC' },
  { week: 20, sleeperWeek: 2, label: 'Divisional', short: 'DIV' },
  { week: 21, sleeperWeek: 3, label: 'Conference Championships', short: 'CONF' },
  { week: 22, sleeperWeek: 4, label: 'Super Bowl', short: 'SB' },
];

export function isValidWeek(week: number): boolean {
  return Number.isInteger(week) && week >= FIRST_WEEK && week <= FINAL_WEEK;
}

export function weekLabel(week: number): string {
  const round = POSTSEASON_ROUNDS.find((r) => r.week === week);
  return round ? round.label : `Week ${week}`;
}

export function weekShortLabel(week: number): string {
  const round = POSTSEASON_ROUNDS.find((r) => r.week === week);
  return round ? round.short : `W${week}`;
}

export function toSleeperWeek(week: number): { seasonType: SeasonType; week: number } {
  if (!isValidWeek(week)) throw new Error(`Invalid week ${week}`);
  const round = POSTSEASON_ROUNDS.find((r) => r.week === week);
  return round ? { seasonType: 'post', week: round.sleeperWeek } : { seasonType: 'regular', week };
}

/** All weeks a league plays, from its start week through the Super Bowl. */
export function leagueWeeks(startWeek: number): number[] {
  const weeks: number[] = [];
  for (let w = startWeek; w <= FINAL_WEEK; w++) weeks.push(w);
  return weeks;
}

/** Start-week choices for the league form. */
export function startWeekOptions(): { week: number; label: string }[] {
  const out: { week: number; label: string }[] = [];
  for (let w = FIRST_WEEK; w <= FINAL_WEEK; w++) {
    const n = FINAL_WEEK - w + 1;
    out.push({ week: w, label: `${weekLabel(w)} (${n} week${n === 1 ? '' : 's'})` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Estimated lineup lock times (first kickoff of each week, US Eastern time).
// These are defaults only; the commissioner can change any week's lock time.
// ---------------------------------------------------------------------------

function nthWeekdayOfMonth(year: number, month0: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month0, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

/** US Eastern is UTC-4 during daylight time (2nd Sun of Mar → 1st Sun of Nov), else UTC-5. */
function easternOffsetHours(year: number, month0: number, day: number): number {
  const dstStart = Date.UTC(year, 2, nthWeekdayOfMonth(year, 2, 0, 2));
  const dstEnd = Date.UTC(year, 10, nthWeekdayOfMonth(year, 10, 0, 1));
  const t = Date.UTC(year, month0, day);
  return t >= dstStart && t < dstEnd ? 4 : 5;
}

/** Convert a wall-clock time in US Eastern to a UTC Date. */
export function easternToUtc(year: number, month0: number, day: number, hour: number, minute: number): Date {
  const base = new Date(Date.UTC(year, month0, day));
  const offset = easternOffsetHours(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());
  return new Date(Date.UTC(year, month0, day, hour + offset, minute));
}

/** Thursday after Labor Day (first Monday of September) — the NFL kickoff game. */
export function seasonKickoffThursday(season: number): Date {
  const laborDay = nthWeekdayOfMonth(season, 8, 1, 1);
  return new Date(Date.UTC(season, 8, laborDay + 3));
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

function atEastern(day: Date, hour: number, minute: number): Date {
  return easternToUtc(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute);
}

/**
 * Estimated first kickoff of `week` in `season`:
 * - Weeks 1–17: Thursday Night Football, 8:15pm ET
 * - Week 18, Wild Card, Divisional: Saturday, 4:30pm ET
 * - Conference Championships: Sunday, 3:00pm ET
 * - Super Bowl: Sunday two weeks after the conference games, 6:30pm ET
 */
export function defaultLockTime(season: number, week: number): Date {
  const thursday = addDays(seasonKickoffThursday(season), 7 * (week - 1));
  if (week <= 17) return atEastern(thursday, 20, 15);
  const week18Saturday = addDays(seasonKickoffThursday(season), 7 * 17 + 2);
  switch (week) {
    case 18:
      return atEastern(week18Saturday, 16, 30);
    case 19:
      return atEastern(addDays(week18Saturday, 7), 16, 30);
    case 20:
      return atEastern(addDays(week18Saturday, 14), 16, 30);
    case 21:
      return atEastern(addDays(week18Saturday, 22), 15, 0);
    case 22:
      return atEastern(addDays(week18Saturday, 36), 18, 30);
    default:
      throw new Error(`Invalid week ${week}`);
  }
}

/** The NFL season (year it starts) that is current or upcoming on `now`. */
export function currentSeason(now: Date = new Date()): number {
  const year = now.getUTCFullYear();
  // Jan–Jul belong to the previous season's postseason/offseason.
  return now.getUTCMonth() < 7 ? year - 1 : year;
}
