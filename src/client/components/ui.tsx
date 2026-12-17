import type { ReactNode } from 'react';
import type { PlayerInfo, TeamSummary } from '../../shared/types';
import { sleeperAvatar } from '../format';

export function PosBadge({ position }: { position: string }) {
  return <span className={`pos pos-${position}`}>{position}</span>;
}

export function PlayerLabel({ player, fallbackId }: { player?: PlayerInfo | null; fallbackId?: string | null }) {
  if (!player) return <span className="muted">{fallbackId ? `Player ${fallbackId}` : 'Empty'}</span>;
  return (
    <span className="player">
      <PosBadge position={player.position} />
      <span className="player-name">{player.name}</span>
      <span className="player-meta">
        {player.position === 'DEF' ? '' : (player.team ?? 'FA')}
        {player.injury ? <span className="injury"> {player.injury}</span> : null}
      </span>
    </span>
  );
}

export function TeamAvatar({ team, size = 32 }: { team: Pick<TeamSummary, 'name' | 'avatar'>; size?: number }) {
  const src = sleeperAvatar(team.avatar);
  const initials = team.name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return src ? (
    <img className="avatar" src={src} alt="" width={size} height={size} />
  ) : (
    <span className="avatar avatar-initials" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {initials}
    </span>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <header className="card-head">
          {title ? <h2>{title}</h2> : <span />}
          {actions ? <div className="card-actions">{actions}</div> : null}
        </header>
      )}
      {children}
    </section>
  );
}

export function ErrorNote({ error }: { error: string | null | undefined }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <p className="muted loading">{label}</p>;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}
