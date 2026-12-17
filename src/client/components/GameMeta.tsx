import { Lock } from 'lucide-react';
import type { GameStatus } from '../../shared/types';

/** "Thu 8:15 PM" in the viewer's time zone. */
export function fmtKickoff(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/** The player's game this week as a short line: opponent and kickoff, live status, or final score. */
export function gameLine(team: string | null, games: Record<string, GameStatus> | null, week: number): { text: string; live: boolean } | null {
  if (!team || !games) return null;
  const g = games[team];
  if (!g) return { text: week <= 18 ? 'Bye' : 'No game', live: false };
  const home = g.home === team;
  const opp = home ? `vs ${g.away}` : `@ ${g.home}`;
  if (g.state === 'pre') return { text: `${opp} · ${fmtKickoff(g.kickoff)}`, live: false };
  const us = home ? g.homeScore : g.awayScore;
  const them = home ? g.awayScore : g.homeScore;
  const score = us != null && them != null ? `${us}–${them}` : '';
  if (g.state === 'in') return { text: `${opp} · ${score} · ${g.detail}`, live: true };
  const result = us != null && them != null ? (us > them ? 'W' : us < them ? 'L' : 'T') : '';
  return { text: `${result} ${score} ${opp}`.trim(), live: false };
}

/** Game info for a player row, with a lock when his game has started. */
export function GameMeta({
  team,
  games,
  week,
  locked,
}: {
  team: string | null;
  games: Record<string, GameStatus> | null;
  week: number;
  locked: boolean;
}) {
  const line = gameLine(team, games, week);
  if (!line && !locked) return null;
  return (
    <span className={`game-meta ${line?.live ? 'live' : ''}`}>
      {locked && <Lock size={11} aria-label="Locked" />}
      {line?.live && <span className="game-dot" aria-hidden="true" />}
      {line && <span>{line.text}</span>}
    </span>
  );
}
