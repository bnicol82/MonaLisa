/** The draft report card: a grade for every team, with the steals and reaches. */
import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import type { DraftReport, PlayerInfo, TeamSummary } from '../../shared/types';
import type { ReportValuePick } from '../../shared/report';
import { Card, ErrorNote, Loading, TeamAvatar } from './ui';
import { Headshot } from './PlayerRow';
import { fmtPoints } from '../format';

function pickLabel(pickNo: number, teams: number) {
  const round = Math.ceil(pickNo / teams);
  return `${round}.${String(pickNo - (round - 1) * teams).padStart(2, '0')}`;
}

function ValueLine({
  kind,
  pick,
  players,
  teams,
  onPlayer,
}: {
  kind: 'steal' | 'reach';
  pick: ReportValuePick;
  players: Record<string, PlayerInfo>;
  teams: number;
  onPlayer: (p: PlayerInfo) => void;
}) {
  const p = players[pick.playerId];
  if (!p) return null;
  const n = Math.abs(pick.diff);
  return (
    <button type="button" className={`report-value ${kind}`} onClick={() => onPlayer(p)}>
      <span className="report-value-tag">{kind === 'steal' ? 'Steal' : 'Reach'}</span>
      <strong>{p.name}</strong>
      <span className="muted">
        {' '}
        at {pickLabel(pick.pickNo, teams)} · {n} pick{n === 1 ? '' : 's'} {kind === 'steal' ? 'after' : 'before'} his rank
      </span>
    </button>
  );
}

export function DraftReportCard({
  leagueId,
  teamById,
  myTeamId,
  onPlayer,
}: {
  leagueId: string;
  teamById: Map<number, TeamSummary>;
  myTeamId: number | null;
  onPlayer: (p: PlayerInfo) => void;
}) {
  const report = useApi<DraftReport>(`/leagues/${leagueId}/draft/report`);
  if (report.error) return <ErrorNote error={report.error} />;
  if (!report.data) return <Loading label="Grading the draft…" />;
  const r = report.data;
  const teams = r.teams.length;
  const sorted = [...r.teams].sort((a, b) => a.place - b.place);
  const headline = (kind: 'steal' | 'reach') => {
    const v = r[kind];
    const p = v ? r.players[v.playerId] : undefined;
    const team = v ? teamById.get(v.teamId) : undefined;
    if (!v || !p) return null;
    return (
      <button type="button" className={`report-headline ${kind}`} onClick={() => onPlayer(p)}>
        <span className="report-headline-label">{kind === 'steal' ? '💎 Steal of the draft' : '🎣 Biggest reach'}</span>
        <span className="row" style={{ gap: 10 }}>
          <Headshot player={p} size={40} />
          <span className="grow" style={{ minWidth: 0 }}>
            <strong className="block ellipsis">{p.name}</strong>
            <span className="small muted">
              {team?.name ?? 'A team'} · {pickLabel(v.pickNo, teams)} · {Math.abs(v.diff)} picks {kind === 'steal' ? 'later' : 'earlier'} than his rank
            </span>
          </span>
        </span>
      </button>
    );
  };
  return (
    <div className="stack">
      {(r.steal || r.reach) && (
        <div className="report-headlines">
          {headline('steal')}
          {headline('reach')}
        </div>
      )}
      <Card className="flush" title="Draft report card" actions={<span className="muted small">Projected rest of season</span>}>
        <ol className="report-list">
          {sorted.map((t) => {
            const team = teamById.get(t.teamId);
            if (!team) return null;
            return (
              <li key={t.teamId} className={t.teamId === myTeamId ? 'mine' : ''}>
                <span className={`report-grade g-${t.grade[0]}`}>{t.grade}</span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <Link to={`../team/${t.teamId}`} className="row report-team">
                    <TeamAvatar team={team} size={26} />
                    <strong className="ellipsis">{team.name}</strong>
                  </Link>
                  <span className="small muted block">
                    #{t.place} of {teams} · {fmtPoints(t.projected)} projected pts
                  </span>
                  {t.steal && <ValueLine kind="steal" pick={t.steal} players={r.players} teams={teams} onPlayer={onPlayer} />}
                  {t.reach && <ValueLine kind="reach" pick={t.reach} players={r.players} teams={teams} onPlayer={onPlayer} />}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="tiny faint" style={{ padding: '0 16px 14px', margin: 0 }}>
          Graded when the draft ended: each player’s projected points per game times the games his NFL team is expected to play in your
          league’s weeks. Steals and reaches compare where a player went with his overall rank.
        </p>
      </Card>
    </div>
  );
}
