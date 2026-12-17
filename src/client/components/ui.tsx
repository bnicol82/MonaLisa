import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { PlayerInfo, TeamSummary } from '../../shared/types';
import { initials, nameHues, sleeperAvatar } from '../format';
import { loadingLine } from '../fun';

export function PosBadge({ position }: { position: string }) {
  return <span className={`pos pos-${position}`}>{position}</span>;
}

/** Compact inline player label (activity feed, confirmations). */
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

/** A team's Sleeper avatar, or its initials on a gradient picked from the name. */
export function TeamAvatar({
  team,
  size = 32,
  ring = false,
}: {
  team: Pick<TeamSummary, 'name' | 'avatar'>;
  size?: number;
  ring?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const src = broken ? null : sleeperAvatar(team.avatar);
  const [a, b] = nameHues(team.name);
  const inner = src ? (
    <img className="avatar" src={src} alt="" width={size} height={size} onError={() => setBroken(true)} />
  ) : (
    <span
      className="avatar-initials"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: `linear-gradient(135deg, hsl(${a} 80% 62%), hsl(${b} 75% 48%))`,
      }}
    >
      {initials(team.name)}
    </span>
  );
  return ring ? <span className="avatar-ring">{inner}</span> : inner;
}

export function Card({
  title,
  actions,
  children,
  className,
  style,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <section className={`card ${className ?? ''}`} style={style}>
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

/** Spinner with a rotating art-studio line, so waiting is a little fun. */
export function Loading({ label }: { label?: string }) {
  const [line, setLine] = useState(() => label ?? loadingLine());
  useEffect(() => {
    if (label) return;
    const id = window.setInterval(() => setLine(loadingLine()), 1800);
    return () => window.clearInterval(id);
  }, [label]);
  return (
    <div className="loading" role="status">
      <span className="spinner" />
      <span>{line}</span>
    </div>
  );
}

export function Empty({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="emoji" aria-hidden="true">
        {emoji}
      </span>
      <strong>{title}</strong>
      {children ? <div className="small">{children}</div> : null}
    </div>
  );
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

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  fill = false,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
  /** Stretch across the row, sharing the width (for many tabs on a phone). */
  fill?: boolean;
}) {
  return (
    <div className={`segmented ${fill ? 'fill' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'on' : ''} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
