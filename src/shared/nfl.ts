/** The 32 NFL teams by the abbreviations Sleeper uses, with their conference and division. */

export type Conference = 'AFC' | 'NFC';

export interface NflTeamInfo {
  abbr: string;
  city: string;
  name: string;
  conference: Conference;
  division: string; // "NFC West"
}

const t = (abbr: string, city: string, name: string, division: string): NflTeamInfo => ({
  abbr,
  city,
  name,
  conference: division.slice(0, 3) as Conference,
  division,
});

export const NFL_TEAMS: Record<string, NflTeamInfo> = Object.fromEntries(
  [
    t('BUF', 'Buffalo', 'Bills', 'AFC East'),
    t('MIA', 'Miami', 'Dolphins', 'AFC East'),
    t('NE', 'New England', 'Patriots', 'AFC East'),
    t('NYJ', 'New York', 'Jets', 'AFC East'),
    t('BAL', 'Baltimore', 'Ravens', 'AFC North'),
    t('CIN', 'Cincinnati', 'Bengals', 'AFC North'),
    t('CLE', 'Cleveland', 'Browns', 'AFC North'),
    t('PIT', 'Pittsburgh', 'Steelers', 'AFC North'),
    t('HOU', 'Houston', 'Texans', 'AFC South'),
    t('IND', 'Indianapolis', 'Colts', 'AFC South'),
    t('JAX', 'Jacksonville', 'Jaguars', 'AFC South'),
    t('TEN', 'Tennessee', 'Titans', 'AFC South'),
    t('DEN', 'Denver', 'Broncos', 'AFC West'),
    t('KC', 'Kansas City', 'Chiefs', 'AFC West'),
    t('LV', 'Las Vegas', 'Raiders', 'AFC West'),
    t('LAC', 'Los Angeles', 'Chargers', 'AFC West'),
    t('DAL', 'Dallas', 'Cowboys', 'NFC East'),
    t('NYG', 'New York', 'Giants', 'NFC East'),
    t('PHI', 'Philadelphia', 'Eagles', 'NFC East'),
    t('WAS', 'Washington', 'Commanders', 'NFC East'),
    t('CHI', 'Chicago', 'Bears', 'NFC North'),
    t('DET', 'Detroit', 'Lions', 'NFC North'),
    t('GB', 'Green Bay', 'Packers', 'NFC North'),
    t('MIN', 'Minnesota', 'Vikings', 'NFC North'),
    t('ATL', 'Atlanta', 'Falcons', 'NFC South'),
    t('CAR', 'Carolina', 'Panthers', 'NFC South'),
    t('NO', 'New Orleans', 'Saints', 'NFC South'),
    t('TB', 'Tampa Bay', 'Buccaneers', 'NFC South'),
    t('ARI', 'Arizona', 'Cardinals', 'NFC West'),
    t('LAR', 'Los Angeles', 'Rams', 'NFC West'),
    t('SF', 'San Francisco', '49ers', 'NFC West'),
    t('SEA', 'Seattle', 'Seahawks', 'NFC West'),
  ].map((team) => [team.abbr, team]),
);

export const CONFERENCES: readonly Conference[] = ['AFC', 'NFC'];

export function isNflTeam(abbr: unknown): abbr is string {
  return typeof abbr === 'string' && abbr in NFL_TEAMS;
}

/** "49ers" (short) or "San Francisco 49ers" (full). */
export function nflTeamName(abbr: string | null | undefined, full = false): string {
  const team = abbr ? NFL_TEAMS[abbr] : undefined;
  if (!team) return abbr ?? '';
  return full ? `${team.city} ${team.name}` : team.name;
}

/** ESPN's id and URL slug for each team (ESPN writes Washington as WSH). */
const ESPN_IDS: Record<string, number> = {
  ARI: 22, ATL: 1, BAL: 33, BUF: 2, CAR: 29, CHI: 3, CIN: 4, CLE: 5, DAL: 6, DEN: 7, DET: 8, GB: 9, HOU: 34, IND: 11,
  JAX: 30, KC: 12, LV: 13, LAC: 24, LAR: 14, MIA: 15, MIN: 16, NE: 17, NO: 18, NYG: 19, NYJ: 20, PHI: 21, PIT: 23,
  SF: 25, SEA: 26, TB: 27, TEN: 10, WAS: 28,
};

export function espnTeam(abbr: string): { id: number; url: string } | null {
  const id = ESPN_IDS[abbr];
  if (id == null) return null;
  const slug = abbr === 'WAS' ? 'wsh' : abbr.toLowerCase();
  return { id, url: `https://www.espn.com/nfl/team/_/name/${slug}` };
}
