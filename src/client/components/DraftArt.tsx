import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { STRATEGIES } from '../../shared/mock';

/** The draft's badge: a football on a gold draft card with a round-1 pick tag. */
export function DraftIcon({ size = 52, live = false }: { size?: number; live?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`draft-icon ${live ? 'live' : ''}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-card`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe08a" />
          <stop offset="0.55" stopColor="#ffb547" />
          <stop offset="1" stopColor="#ff6f61" />
        </linearGradient>
        <linearGradient id={`${id}-ball`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a8592c" />
          <stop offset="1" stopColor="#6b3216" />
        </linearGradient>
      </defs>
      {/* the draft card */}
      <rect x="6" y="4" width="46" height="54" rx="10" fill={`url(#${id}-card)`} />
      <rect x="6" y="4" width="46" height="54" rx="10" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" />
      <rect x="14" y="44" width="30" height="4" rx="2" fill="rgba(42,26,5,0.28)" />
      <rect x="18" y="51" width="22" height="3" rx="1.5" fill="rgba(42,26,5,0.18)" />
      {/* the football */}
      <g transform="rotate(-35 29 25)">
        <ellipse cx="29" cy="25" rx="17" ry="10.5" fill={`url(#${id}-ball)`} stroke="#3d1b0a" strokeWidth="1.5" />
        <path d="M15.5 21.5 q-1.2 3.5 0 7 M42.5 21.5 q1.2 3.5 0 7" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <line x1="21" y1="25" x2="37" y2="25" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        {[23.5, 27, 30.5, 34].map((x) => (
          <line key={x} x1={x} y1="22.4" x2={x} y2="27.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        ))}
      </g>
      {/* the pick tag */}
      <circle cx="50" cy="50" r="11" fill="#141a2e" stroke="#ffd36b" strokeWidth="2" />
      <text x="50" y="54.2" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#ffd36b" fontFamily="system-ui, sans-serif">
        R1
      </text>
    </svg>
  );
}

/** A coach's play diagram (X's, O's and a route) for the mock draft. */
export function PlaybookIcon({ size = 56 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="playbook-icon" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-board`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1fa36b" />
          <stop offset="1" stopColor="#0d5c45" />
        </linearGradient>
      </defs>
      {/* the clipboard */}
      <rect x="8" y="8" width="48" height="52" rx="9" fill={`url(#${id}-board)`} stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
      <rect x="22" y="4" width="20" height="9" rx="3.5" fill="#cfd6e6" stroke="#8792ad" strokeWidth="1.2" />
      {/* yard lines */}
      <line x1="14" y1="28" x2="50" y2="28" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" strokeDasharray="3 3" />
      <line x1="14" y1="44" x2="50" y2="44" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" strokeDasharray="3 3" />
      {/* the O's */}
      {[
        [19, 51],
        [32, 51],
        [45, 51],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="3.6" fill="none" stroke="#fff" strokeWidth="2" />
      ))}
      {/* the X's */}
      {[
        [20, 21],
        [44, 19],
      ].map(([x, y]) => (
        <g key={x} stroke="#ffd36b" strokeWidth="2.2" strokeLinecap="round">
          <line x1={x - 3.2} y1={y - 3.2} x2={x + 3.2} y2={y + 3.2} />
          <line x1={x + 3.2} y1={y - 3.2} x2={x - 3.2} y2={y + 3.2} />
        </g>
      ))}
      {/* the route */}
      <path d="M32 47 C32 38 31 34 38 30 S46 26 47 24" fill="none" stroke="#7fd4ff" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M44.2 22.6 L48 23.4 L46.6 27" fill="none" stroke="#7fd4ff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** "Practice with a mock draft": the computer GMs waiting for you, and a start button. */
export function MockDraftCta({ leagueId }: { leagueId: string }) {
  const all = Object.values(STRATEGIES);
  const shown = all.slice(0, 4);
  return (
    <Link to={`/l/${leagueId}/mock`} className="mock-cta" aria-label="Practice with a mock draft">
      <span className="mock-cta-art">
        <PlaybookIcon size={58} />
      </span>
      <span className="mock-cta-body">
        <span className="mock-cta-eyebrow">Practice mode</span>
        <strong className="mock-cta-title">Run a mock draft</strong>
        <span className="mock-cta-sub">Take on computer GMs who each play a different strategy. Nothing counts.</span>
        <span className="mock-cta-foot">
          <span className="mock-cta-gms" aria-hidden="true">
            {shown.map((s) => (
              <span key={s.key} className="mock-gm" title={s.label}>
                {s.emoji}
              </span>
            ))}
            <span className="mock-gm more">+{all.length - shown.length}</span>
          </span>
          <span className="mock-cta-go">
            Start <ChevronRight size={16} />
          </span>
        </span>
      </span>
    </Link>
  );
}
