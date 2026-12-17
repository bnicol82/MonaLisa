import type { LeagueDetail } from '../shared/types';

/**
 * Can the signed-in manager add or drop players right now? With weekly waivers, only on their
 * turn; the commissioner can always manage other teams (see the team page).
 */
export function canMovePlayers(league: LeagueDetail, teamId = league.myTeamId): boolean {
  if (teamId == null || league.draftStatus !== 'complete') return false;
  const forOther = league.isCommissioner && teamId !== league.myTeamId;
  if (forOther) return true;
  if (league.waivers.mode === 'off') return league.isCommissioner;
  if (league.waivers.mode === 'open') return true;
  return league.waivers.open && league.waivers.onClockTeamId === teamId;
}

/** Is it this manager's waiver turn? (For badges and callouts.) */
export function myWaiverTurn(league: LeagueDetail): boolean {
  return league.waivers.mode === 'waivers' && league.waivers.open && league.myTeamId != null && league.waivers.onClockTeamId === league.myTeamId;
}
