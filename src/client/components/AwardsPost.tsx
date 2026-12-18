import { useState } from 'react';
import { Camera } from 'lucide-react';
import { TeamAvatar } from './ui';
import { RecapSheet } from './RecapCard';
import type { LeagueDetail, RecapResponse, TeamSummary } from '../../shared/types';

/** Mona Lisa's weekly awards post in the league chat. */
export function AwardsPost({ league, recap, teamById }: { league: LeagueDetail; recap: RecapResponse; teamById: Map<number, TeamSummary> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="awards-post">
      <div className="awards-post-head">
        <span aria-hidden="true">🏆</span>
        <strong>{recap.label} awards</strong>
      </div>
      <ul>
        {recap.awards.map((a) => {
          const team = teamById.get(a.teamId);
          return (
            <li key={`${a.key}-${a.teamId}`}>
              <span className="awards-emoji" aria-hidden="true">
                {a.emoji}
              </span>
              <span className="grow" style={{ minWidth: 0 }}>
                <small>{a.title}</small>
                <span className="row" style={{ gap: 6, minWidth: 0 }}>
                  {team && <TeamAvatar team={team} size={18} />}
                  <strong className="ellipsis">{team?.name ?? 'A team'}</strong>
                </span>
                {a.key !== 'dead' && a.key !== 'lifesupport' && <span className="tiny muted block">{a.detail}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-small btn-ghost btn-block" onClick={(e) => (e.stopPropagation(), setOpen(true))}>
        <Camera size={15} /> Open the recap card
      </button>
      {/* Taps inside the sheet shouldn't open the chat bubble's reaction picker. */}
      <span onClick={(e) => e.stopPropagation()}>
        <RecapSheet league={league} open={open} onClose={() => setOpen(false)} week={recap.week} />
      </span>
    </div>
  );
}
