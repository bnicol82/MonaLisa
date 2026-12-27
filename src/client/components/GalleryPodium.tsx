import { Link } from 'react-router-dom';
import type { StandingsRow, TeamSummary } from '../../shared/types';
import { fmtPts1, initials } from '../format';
import { CountUp } from './CountUp';
import { teamGradient, useTeamLogo } from './ui';

const METAL = ['gold', 'silver', 'bronze'] as const;
const PLACE = ['1st', '2nd', '3rd'] as const;

/** The top three as framed portraits on a gallery wall: gold, silver and bronze frames with museum labels. */
export function GalleryPodium({ standings, teamById, myTeamId }: { standings: StandingsRow[]; teamById: Map<number, TeamSummary>; myTeamId: number | null }) {
  const top = standings.slice(0, 3).filter((row) => teamById.has(row.teamId));
  if (top.length < 2) return null;
  const lead = top[0]!.total;
  const margin = lead - top[1]!.total;
  return (
    <section className="card gallery" aria-label="Top three">
      <div className="gallery-wall">
        {top.map((row, i) => {
          const team = teamById.get(row.teamId)!;
          // Tied teams share a place, and so a frame color.
          const place = Math.min(row.rank, 3) - 1;
          const behind = lead - row.total;
          const gap = i === 0 ? (margin > 0 ? `Leads by ${fmtPts1(margin)}` : 'Tied for 1st') : behind > 0 ? `${fmtPts1(behind)} back` : 'Tied for 1st';
          return (
            <Link key={row.teamId} to={`team/${team.id}`} className={`exhibit e${i + 1} ${METAL[place]}`}>
              <span className="exhibit-wires" aria-hidden="true" />
              <span className="frame">
                {place === 0 && <Crest />}
                <span className="frame-mat">
                  <Portrait team={team} />
                </span>
                <span className="frame-plate">{PLACE[place]}</span>
              </span>
              <span className="exhibit-label">
                <strong>{team.name}</strong>
                <span className="pts">
                  <CountUp value={row.total} decimals={1} /> <small>pts</small>
                </span>
                <span className="gap">{gap}</span>
                {team.id === myTeamId && <span className="you">Your team</span>}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/** The team's photo filling the canvas, or its emoji or initials over a hazy landscape in the team's color. */
function Portrait({ team }: { team: TeamSummary }) {
  const { src, emoji, onError } = useTeamLogo(team, true);
  return (
    <span className="canvas" style={{ background: teamGradient(team, 160) }} aria-hidden="true">
      {src ? (
        <img src={src} alt="" onError={onError} />
      ) : (
        <>
          <svg className="canvas-land" viewBox="0 0 100 120" preserveAspectRatio="xMidYMax slice">
            <path d="M0 62 L12 50 L20 57 L33 40 L44 56 L55 47 L68 60 L80 43 L91 54 L100 48 V120 H0Z" fill="#fff" opacity=".17" />
            <path d="M0 74 C14 62 26 70 38 66 S62 58 74 68 S92 66 100 62 V120 H0Z" fill="#0b1030" opacity=".16" />
            <path d="M60 68 C44 74 78 80 58 88 S24 98 40 120 H62 C48 104 74 98 76 88 S54 76 64 68Z" fill="#fff" opacity=".2" />
            <path d="M0 92 C18 80 30 92 40 98 S52 112 48 120 H0Z" fill="#0b1030" opacity=".26" />
            <path d="M100 86 C86 82 78 92 74 100 S66 112 68 120 H100Z" fill="#0b1030" opacity=".26" />
          </svg>
          <span className={emoji ? 'canvas-emoji' : 'canvas-initials'}>{emoji ?? initials(team.name)}</span>
        </>
      )}
    </span>
  );
}

/** The crown and leaf scrolls carved on top of the winner's frame. */
function Crest() {
  const leaf = 'M44 33 C36 24 24 22 13 27 C8 29 4 27 3 23 C-1 30 5 36 13 35 C24 34 33 36 44 38Z';
  return (
    <svg className="crest" viewBox="0 0 120 42" aria-hidden="true">
      <defs>
        <linearGradient id="crest-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff0bf" />
          <stop offset=".45" stopColor="#efbb4a" />
          <stop offset="1" stopColor="#99611a" />
        </linearGradient>
      </defs>
      <g fill="url(#crest-gold)" stroke="#5e380b" strokeWidth="1.2" strokeLinejoin="round">
        <path d={leaf} />
        <path d={leaf} transform="translate(120 0) scale(-1 1)" />
        <path d="M39 38 L35 13 L48 23 L60 5 L72 23 L85 13 L81 38Z" />
        <circle cx="35" cy="11" r="3" />
        <circle cx="60" cy="4.2" r="3.4" />
        <circle cx="85" cy="11" r="3" />
      </g>
      <path d="M40 32.5 H80" stroke="#5e380b" strokeWidth="1.2" />
      <path d="M60 22 l4 4.5 -4 4.5 -4 -4.5Z" fill="#ff5d73" stroke="#5e380b" strokeWidth=".9" />
      <circle cx="47.5" cy="27.5" r="2.1" fill="#4fc3ff" stroke="#5e380b" strokeWidth=".8" />
      <circle cx="72.5" cy="27.5" r="2.1" fill="#4fc3ff" stroke="#5e380b" strokeWidth=".8" />
    </svg>
  );
}
