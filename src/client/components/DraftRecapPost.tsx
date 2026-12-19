import { Link } from 'react-router-dom';
import { ClipboardList, Printer } from 'lucide-react';
import { TeamAvatar } from './ui';
import { DraftIcon } from './DraftArt';
import type { DraftReport, LeagueDetail, TeamSummary } from '../../shared/types';

function pickLabel(pickNo: number, teams: number) {
  const round = Math.ceil(pickNo / teams);
  return `${round}.${String(pickNo - (round - 1) * teams).padStart(2, '0')}`;
}

/** Mona Lisa's post in chat when the draft ends: every team's grade, the steal and the reach. */
export function DraftRecapPost({ league, report, teamById }: { league: LeagueDetail; report: DraftReport; teamById: Map<number, TeamSummary> }) {
  const teams = report.teams.length;
  const sorted = [...report.teams].sort((a, b) => a.place - b.place);
  const value = (kind: 'steal' | 'reach') => {
    const v = report[kind];
    const p = v ? report.players[v.playerId] : undefined;
    if (!v || !p) return null;
    const team = teamById.get(v.teamId);
    const n = Math.abs(v.diff);
    return (
      <li className={`draft-recap-value ${kind}`}>
        <span className="awards-emoji" aria-hidden="true">
          {kind === 'steal' ? '💎' : '🎣'}
        </span>
        <span className="grow" style={{ minWidth: 0 }}>
          <small>{kind === 'steal' ? 'Steal of the draft' : 'Biggest reach'}</small>
          <strong className="block">{p.name}</strong>
          <span className="tiny muted block">
            {team?.name ?? 'A team'} · pick {pickLabel(v.pickNo, teams)} · {n} pick{n === 1 ? '' : 's'} {kind === 'steal' ? 'after' : 'before'} his rank
          </span>
        </span>
      </li>
    );
  };
  return (
    <div className="awards-post draft-recap-post">
      <div className="awards-post-head">
        <DraftIcon size={26} />
        <strong>The draft is in the books</strong>
      </div>
      <ol className="draft-recap-grades" aria-label="Draft grades">
        {sorted.map((t) => {
          const team = teamById.get(t.teamId);
          return (
            <li key={t.teamId} className={t.teamId === league.myTeamId ? 'me' : ''}>
              <span className="rank">{t.place}</span>
              {team && <TeamAvatar team={team} size={22} />}
              <span className="grow ellipsis">{team?.name ?? 'Former team'}</span>
              <span className="tiny muted">{Math.round(t.projected)} pts</span>
              <span className={`report-grade sm g-${t.grade[0]}`}>{t.grade}</span>
            </li>
          );
        })}
      </ol>
      <ul>
        {value('steal')}
        {value('reach')}
      </ul>
      <p className="tiny faint" style={{ margin: '0 0 8px' }}>
        Grades are projected points for the rest of the season. Picks are judged against each player's rank.
      </p>
      <div className="row" style={{ gap: 6 }} onClick={(e) => e.stopPropagation()}>
        <Link to={`/l/${league.id}/draft?view=grades`} className="btn btn-small btn-ghost grow">
          <ClipboardList size={15} /> Report card
        </Link>
        <Link to={`/l/${league.id}/boards`} className="btn btn-small btn-ghost grow">
          <Printer size={15} /> Draft board
        </Link>
      </div>
    </div>
  );
}
