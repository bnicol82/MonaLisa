import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, Loading, PlayerLabel, TeamAvatar } from '../components/ui';
import type { ScoresResponse } from '../../shared/types';
import { STARTER_SLOTS } from '../../shared/rules';
import { weekShortLabel } from '../../shared/weeks';
import { fmtPoints } from '../format';

export function StandingsPage() {
  const { league } = useLeague();
  const scores = useApi<ScoresResponse>(`/leagues/${league.id}/scores`, 2 * 60_000);
  const lockedWeeks = scores.data?.weeks.filter((w) => w.locked) ?? [];
  const [week, setWeek] = useState<number | null>(null);

  useEffect(() => {
    if (week == null && lockedWeeks.length) setWeek(lockedWeeks[lockedWeeks.length - 1].week);
  }, [lockedWeeks, week]);

  if (scores.error) return <ErrorNote error={scores.error} />;
  if (!scores.data) return <Loading label="Tallying points…" />;
  const { standings, weeks, teamWeeks, players, warnings } = scores.data;
  const teamById = new Map(league.teams.map((t) => [t.id, t]));
  const anyLive = weeks.some((w) => w.live);

  return (
    <div className="stack">
      {league.draftStatus !== 'complete' && (
        <div className="callout">
          {league.draftStatus === 'pre' ? 'The draft hasn’t started yet.' : 'The draft is underway.'}{' '}
          <Link to="draft">Go to the draft room →</Link>
        </div>
      )}
      {warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}

      <Card
        title="Standings"
        actions={anyLive ? <span className="live-dot">Live</span> : <span className="muted small">Total points, all weeks</span>}
      >
        <div className="table-scroll">
          <table className="table standings">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Team</th>
                {weeks.map((w) => (
                  <th key={w.week} className={`num ${w.locked ? '' : 'muted'}`} title={w.label}>
                    {weekShortLabel(w.week)}
                  </th>
                ))}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row) => {
                const team = teamById.get(row.teamId);
                if (!team) return null;
                return (
                  <tr key={row.teamId} className={row.teamId === league.myTeamId ? 'mine' : ''}>
                    <td className="num rank">{row.rank}</td>
                    <td>
                      <Link to={`team/${team.id}`} className="team-cell">
                        <TeamAvatar team={team} size={28} />
                        <span>
                          <strong>{team.name}</strong>
                          <span className="muted small block">{team.managerName}</span>
                        </span>
                      </Link>
                    </td>
                    {weeks.map((w) => (
                      <td key={w.week} className="num">
                        {w.locked ? fmtPoints(row.weeks[w.week]) : '–'}
                      </td>
                    ))}
                    <td className="num total">{fmtPoints(row.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {lockedWeeks.length > 0 && week != null && (
        <Card
          title="Lineups"
          actions={
            <select aria-label="Week" value={week} onChange={(e) => setWeek(Number(e.target.value))}>
              {lockedWeeks.map((w) => (
                <option key={w.week} value={w.week}>
                  {w.label}
                  {w.live ? ' (live)' : ''}
                </option>
              ))}
            </select>
          }
        >
          <div className="lineup-grid">
            {standings.map((row) => {
              const team = teamById.get(row.teamId);
              const tw = teamWeeks.find((x) => x.teamId === row.teamId && x.week === week);
              if (!team || !tw) return null;
              return (
                <div key={team.id} className="lineup-card">
                  <div className="lineup-card-head">
                    <strong>{team.name}</strong>
                    <span className="total">{fmtPoints(tw.total)}</span>
                  </div>
                  <ul className="lineup-list">
                    {tw.starters.map((s) => (
                      <li key={s.slot}>
                        <span className="slot-tag">{STARTER_SLOTS[s.slot].id === 'SUPER_FLEX' ? 'SF' : 'FLX'}</span>
                        <PlayerLabel player={s.playerId ? players[s.playerId] : null} fallbackId={s.playerId} />
                        <span className="num">{fmtPoints(s.points)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <p className="muted small">Updated {new Date(scores.data.updatedAt).toLocaleTimeString()} · Weeks score once their lineups lock.</p>
    </div>
  );
}
