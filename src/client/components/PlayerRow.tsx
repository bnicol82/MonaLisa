import { useState, type ReactNode } from 'react';
import type { PlayerInfo } from '../../shared/types';
import { fmtPts1, playerHeadshot, teamLogo } from '../format';
import { PosBadge } from './ui';
import { PlayoffBadge, useEliminated } from '../nfl';

const POS_COLOR: Record<string, string> = {
  QB: 'var(--pos-QB)',
  RB: 'var(--pos-RB)',
  WR: 'var(--pos-WR)',
  TE: 'var(--pos-TE)',
  K: 'var(--pos-K)',
  DEF: 'var(--pos-DEF)',
};

/** Player photo (or team logo for defenses) in a ring of the position's color. */
export function Headshot({ player, size = 44 }: { player: Pick<PlayerInfo, 'id' | 'name' | 'position'>; size?: number }) {
  const [broken, setBroken] = useState(false);
  const isDef = player.position === 'DEF';
  return (
    <span
      className={`headshot ${isDef ? 'def' : ''}`}
      style={{ width: size, height: size, fontSize: size, ['--ring' as string]: POS_COLOR[player.position] ?? 'var(--faint)' }}
    >
      {!broken ? (
        <img src={playerHeadshot(player.id, player.position)} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="headshot-fallback">{isDef ? player.id : player.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>
      )}
    </span>
  );
}

export function TeamMark({ team }: { team: string }) {
  const [broken, setBroken] = useState(false);
  return broken ? null : <img className="team-logo" src={teamLogo(team)} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

export function InjuryTag({ injury }: { injury: string | null }) {
  if (!injury) return null;
  const short = injury === 'Questionable' ? 'Q' : injury === 'Doubtful' ? 'D' : injury === 'Out' ? 'O' : injury === 'Suspended' ? 'Sus' : injury;
  return (
    <span className={`tag tag-${short}`} title={injury}>
      {short}
    </span>
  );
}

export interface StatCell {
  label: string;
  value: number | null | undefined;
  kind?: 'proj' | 'hot' | 'games';
  /** Replaces the small label under the number (e.g. "proj 14.2" under a player's points). */
  sub?: string;
}

/**
 * One player, Sleeper-app style: photo, name, position and team, then stat columns.
 * Pass `onClick` to make the whole row tappable.
 */
export function PlayerRow({
  player,
  stats = [],
  leading,
  trailing,
  extraMeta,
  detail,
  line,
  onClick,
  state,
  label,
}: {
  player: PlayerInfo;
  stats?: StatCell[];
  leading?: ReactNode;
  trailing?: ReactNode;
  extraMeta?: ReactNode;
  /** This week's game, on a line of its own under the name and points. */
  detail?: ReactNode;
  /** His box score for the week, one string per part of his game ("10 CAR, 30 YD"). It gets the full width under the name. */
  line?: string[];
  onClick?: () => void;
  state?: 'selected' | 'target' | 'dim';
  label?: string;
}) {
  // In the NFL postseason, players whose team is out can't score again.
  const eliminated = useEliminated(player.team);
  const lined = detail != null || (line != null && line.length > 0);
  const body = (
    <>
      {leading}
      <Headshot player={player} />
      <span className="player-main">
        <span className="name">{player.name}</span>
        <span className="meta">
          <PosBadge position={player.position} />
          {player.team && player.position !== 'DEF' ? (
            <>
              <TeamMark team={player.team} />
              <span>{player.team}</span>
            </>
          ) : player.position !== 'DEF' ? (
            <span>FA</span>
          ) : null}
          <PlayoffBadge team={player.team} />
          {eliminated && <span className="tag tag-out-team">Eliminated</span>}
          <InjuryTag injury={player.injury} />
          {extraMeta}
        </span>
      </span>
      {stats.length > 0 && (
        <span className="player-stats">
          {stats.map((s) => (
            <span key={s.label} className={`stat ${s.kind ?? ''}`}>
              <b>{fmtPts1(s.value)}</b>
              <small>{s.sub ?? s.label}</small>
            </span>
          ))}
        </span>
      )}
      {lined && (
        <span className="player-under">
          {detail && <span className="detail">{detail}</span>}
          {line != null && line.length > 0 && (
            <span className="stat-line">
              {line.map((part) => (
                // Break after a comma, never between a number and its unit.
                <span key={part}>{part.replace(/(?<!,) /g, '\u00a0')}</span>
              ))}
            </span>
          )}
        </span>
      )}
    </>
  );
  const cls = `player-row ${state ?? ''} ${eliminated ? 'eliminated' : ''}`;
  if (!onClick) {
    return (
      <div className={`${cls} ${lined ? 'lined' : ''}`}>
        {body}
        {trailing}
      </div>
    );
  }
  // Keep the trailing action (a button) outside the tappable area so taps don't collide.
  return (
    <div className={`${cls} has-hit`}>
      <button type="button" className={`player-hit ${lined ? 'lined' : ''}`} onClick={onClick} aria-label={label}>
        {body}
      </button>
      {trailing}
    </div>
  );
}
