import { useEffect, useMemo, useRef, useState } from 'react';
import { sounds } from '../sound';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronDown, ListOrdered, RefreshCw } from 'lucide-react';
import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Loading, TeamAvatar } from '../components/ui';
import { Headshot, PlayerRow, TeamMark, type StatCell } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { GameMeta, fmtKickoff } from '../components/GameMeta';
import { STARTER_SLOTS } from '../../shared/rules';
import { fmtPts1, fmtTime } from '../format';
import type { GameStatus, LiveResponse, LiveTeam, PlayerInfo, TeamSummary } from '../../shared/types';

/** Game day: live points, who's left to play, and projected finals for every team. */
export function LivePage() {
  const { league } = useLeague();
  const [week, setWeek] = useState<number | null>(null);
  const [pollMs, setPollMs] = useState(60_000);
  const live = useApi<LiveResponse>(`/leagues/${league.id}/live${week ? `?week=${week}` : ''}`, pollMs);
  const [open, setOpen] = useState<Set<number>>(() => new Set(league.myTeamId != null ? [league.myTeamId] : []));
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);

  const data = live.data;
  // Your team scored since the last update: play the points sound.
  const myPoints = data?.teams.find((t) => t.teamId === league.myTeamId)?.points ?? null;
  const heard = useRef<{ week: number; points: number } | null>(null);
  useEffect(() => {
    if (!data || myPoints == null) return;
    const was = heard.current;
    if (was && was.week === data.week && myPoints > was.points + 0.05 && !data.closed) sounds.score();
    heard.current = { week: data.week, points: myPoints };
  }, [data, myPoints]);
  const nextPoll = (data?.refreshIn ?? 60) * 1000;
  if (nextPoll !== pollMs) setPollMs(nextPoll);

  if (live.error && !data) return <ErrorNote error={live.error} />;
  if (!data) return <Loading label="Loading game day…" />;

  const gamesByTeam: Record<string, GameStatus> = Object.fromEntries(data.games.flatMap((g) => [[g.home, g], [g.away, g]]));
  const anyLive = data.games.some((g) => g.state === 'in');
  // Weeks worth showing: every week that has started, plus the next one.
  const shown = league.weeks.filter((w, i) => w.locked || i === league.weeks.findIndex((x) => !x.locked));
  const toggle = (id: number) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="stack">
      {shown.length > 1 && (
        <div className="week-strip" role="tablist" aria-label="Week">
          {shown.map((w) => (
            <button
              key={w.week}
              role="tab"
              aria-selected={w.week === data.week}
              className={`week-chip ${w.week === data.week ? 'on' : ''}`}
              onClick={() => setWeek(w.week)}
            >
              <span>{w.label}</span>
              <strong>{w.locked && !w.closed ? <span className="next">Live</span> : w.locked ? 'Final' : 'Next'}</strong>
            </button>
          ))}
        </div>
      )}

      {data.warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}

      <Card
        className="flush"
        title={data.label}
        actions={
          <span className="row" style={{ gap: 8 }}>
            {anyLive ? <span className="pill-live">Live</span> : <span className="muted small">{statusLine(data)}</span>}
            <button className="icon-btn sm" aria-label="Refresh" onClick={() => void live.reload()}>
              <RefreshCw size={15} />
            </button>
          </span>
        }
      >
        {data.teams.length === 0 ? (
          <Empty emoji="🖼️" title="No teams yet" />
        ) : (
          <ol className="leaderboard live-board">
            {data.teams.map((row, i) => {
              const team = teamById.get(row.teamId);
              if (!team) return null;
              const expanded = open.has(row.teamId);
              return (
                <li key={row.teamId}>
                  <button
                    type="button"
                    className={`leader ${team.id === league.myTeamId ? 'mine' : ''}`}
                    aria-expanded={expanded}
                    onClick={() => toggle(row.teamId)}
                  >
                    <span className="rank">{i + 1}</span>
                    <TeamAvatar team={team} size={40} />
                    <span className="who">
                      <strong>{team.name}</strong>
                      <span>{progressLine(row, data.locked)}</span>
                      <ProgressDots row={row} />
                    </span>
                    <span className="total">
                      {data.locked ? fmtPts1(row.points) : fmtPts1(row.projected)}
                      <small>{data.locked ? (data.hasProjections && !data.closed ? `proj ${fmtPts1(row.projected)}` : 'pts') : 'proj'}</small>
                    </span>
                    <ChevronDown size={16} className={`faint chevron ${expanded ? 'up' : ''}`} aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div className="live-starters">
                      {row.starters.map((s) => {
                        const p = s.playerId ? data.players[s.playerId] : null;
                        const tag = (
                          <span className={`slot-tag ${s.slot === 0 ? 'sf' : ''}`} title={STARTER_SLOTS[s.slot]?.label}>
                            {s.slot === 0 ? 'SUPER FLEX' : 'FLEX'}
                          </span>
                        );
                        if (!p) {
                          return (
                            <div key={s.slot} className="player-row">
                              {tag}
                              <span className="empty-slot">Empty</span>
                            </div>
                          );
                        }
                        // Still to play: his projection. Playing: points so far and projected final. Done: points.
                        // Points on top (0.0 until his game starts), projection underneath, like the team totals.
                        const started = data.locked && (s.state === 'in' || s.state === 'post');
                        const projValue = s.state === 'in' ? s.projected : s.projection;
                        const stats: StatCell[] = [
                          {
                            label: 'pts',
                            value: started ? s.points : 0,
                            kind: !started ? 'proj' : s.points >= 20 ? 'hot' : undefined,
                            sub: data.hasProjections && projValue != null ? `proj ${fmtPts1(projValue)}` : undefined,
                          },
                        ];
                        return (
                          <PlayerRow
                            key={s.slot}
                            player={p}
                            leading={tag}
                            stats={stats}
                            line={s.line}
                            detail={<GameMeta team={p.team} games={data.games.length ? gamesByTeam : null} week={data.week} locked={false} />}
                            onClick={() => setSheetPlayer(p)}
                          />
                        );
                      })}
                      <Link className="btn btn-small btn-ghost live-team-link" to={`../team/${row.teamId}`}>
                        {team.id === league.myTeamId ? 'My team' : `${team.name}’s team`}
                      </Link>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <p className="muted small" style={{ padding: '4px 16px 14px' }}>
          Updated {fmtTime(data.updatedAt)}
          {data.locked && data.hasProjections && !data.closed ? ' · projected finals add each player’s projection for the time left in his game' : ''}
        </p>
      </Card>

      {data.locked && <IfItEndedNow data={data} teamById={teamById} myTeamId={league.myTeamId} />}

      {data.games.length > 0 && <NflGames data={data} teamById={teamById} myTeamId={league.myTeamId} />}

      {league.draftStatus === 'complete' && (
        <div className="row" style={{ gap: 8 }}>
          <Link to="../draft?view=grades" className="btn btn-ghost grow">
            📝 Draft grades
          </Link>
          <Link to="../draft?view=board" className="btn btn-ghost grow">
            <ListOrdered size={16} /> Draft board
          </Link>
        </div>
      )}

      <PlayerSheet league={league} player={sheetPlayer} onClose={() => setSheetPlayer(null)} />
    </div>
  );
}

function statusLine(data: LiveResponse): string {
  if (!data.locked) {
    const first = data.games[0];
    return first ? `Kicks off ${fmtKickoff(first.kickoff)}` : 'Not started';
  }
  const left = data.games.filter((g) => g.state !== 'post').length;
  if (data.games.length && left === 0) return 'Final';
  return left ? `${left} game${left === 1 ? '' : 's'} left` : data.closed ? 'Locked' : 'Under way';
}

function progressLine(row: LiveTeam, started: boolean): string {
  const unset = row.starters.filter((s) => !s.playerId).length;
  const empty = unset ? `${unset} empty` : '';
  if (!started) return [`${row.toPlay} to play`, empty].filter(Boolean).join(' · ');
  const parts = [row.playing ? `${row.playing} playing` : '', row.toPlay ? `${row.toPlay} to play` : '', row.done ? `${row.done} done` : '', empty];
  return parts.filter(Boolean).join(' · ') || 'No starters';
}

/** One dot per starter: hollow = still to play, pulsing = playing, filled = done, dashed = empty slot. */
function ProgressDots({ row }: { row: LiveTeam }) {
  return (
    <span className="live-dots" aria-hidden="true">
      {row.starters.map((s) => (
        <span key={s.slot} className={`dot ${s.playerId ? s.state : 'unset'}`} />
      ))}
    </span>
  );
}

/** Season standings if the week ended right now, with movement against last week. */
function IfItEndedNow({ data, teamById, myTeamId }: { data: LiveResponse; teamById: Map<number, TeamSummary>; myTeamId: number | null }) {
  const anyBefore = data.teams.some((t) => t.before !== 0);
  if (!anyBefore) return null;
  const was = new Map([...data.teams].sort((a, b) => b.before - a.before).map((t, i) => [t.teamId, i + 1]));
  const rows = [...data.teams].sort((a, b) => b.before + b.points - (a.before + a.points));
  return (
    <Card className="flush" title={data.closed ? 'Season standings' : 'If it ended now'} actions={<span className="muted small">Season total</span>}>
      <ol className="leaderboard">
        {rows.map((row, i) => {
          const team = teamById.get(row.teamId);
          if (!team) return null;
          const delta = (was.get(row.teamId) ?? i + 1) - (i + 1);
          return (
            <li key={row.teamId}>
              <Link to={`../team/${row.teamId}`} className={`leader compact ${row.teamId === myTeamId ? 'mine' : ''}`}>
                <span className="rank">{i + 1}</span>
                <TeamAvatar team={team} size={32} />
                <span className="who">
                  <strong>{team.name}</strong>
                  <span>
                    {delta > 0 && (
                      <span className="move up">
                        <ArrowUp size={12} />
                        {delta}
                      </span>
                    )}
                    {delta < 0 && (
                      <span className="move down">
                        <ArrowDown size={12} />
                        {-delta}
                      </span>
                    )}
                    {delta === 0 && 'No change'}
                  </span>
                </span>
                <span className="total">
                  {fmtPts1(row.before + row.points)}
                  <small>+{fmtPts1(row.points)}</small>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** Live games first, then the ones still to come, then finals. */
const GAME_ORDER: Record<GameStatus['state'], number> = { in: 0, pre: 1, post: 2 };

/** The week's NFL games: each score with the league starters in it beside it, by manager. Games without any go in a short list at the end. */
function NflGames({ data, teamById, myTeamId }: { data: LiveResponse; teamById: Map<number, TeamSummary>; myTeamId: number | null }) {
  // Your players first, then the other managers in this week's order.
  const teams = [...data.teams].sort((a, b) => Number(b.teamId === myTeamId) - Number(a.teamId === myTeamId));
  // Two managers with the same name (or none yet) go by their team names.
  const names = [...teamById.values()].map((t) => t.managerName);
  const managerOf = (t: TeamSummary) => (!t.managerName || t.managerName === 'TBD' || names.filter((n) => n === t.managerName).length > 1 ? t.name : t.managerName);
  const games = [...data.games]
    .sort((a, b) => GAME_ORDER[a.state] - GAME_ORDER[b.state])
    .map((g) => ({
      g,
      lead: g.homeScore != null && g.awayScore != null ? Math.sign(g.homeScore - g.awayScore) : 0,
      status: g.state === 'pre' ? fmtKickoff(g.kickoff) : g.detail,
      managers: teams.flatMap((t) => {
        const team = teamById.get(t.teamId);
        const players = t.starters.map((s) => (s.playerId ? data.players[s.playerId] : null)).filter((p): p is PlayerInfo => p != null && (p.team === g.home || p.team === g.away));
        return team && players.length ? [{ team, players }] : [];
      }),
    }));
  const ours = games.filter((x) => x.managers.length > 0);
  const quiet = games.filter((x) => x.managers.length === 0);
  // Room for the longest manager name (or its longest word, when it's long enough to wrap), so the rest goes to the players.
  const managers = ours.flatMap((x) => x.managers.map((m) => managerOf(m.team)));
  const longest = (texts: string[]) => Math.max(0, ...texts.map((t) => t.length));
  const chars = Math.max(longest(managers.flatMap((m) => m.split(/\s+/))), Math.min(10, longest(managers)));
  return (
    <Card className="flush" title="NFL games">
      <div className="nfl-games" style={{ ['--chars' as string]: chars }}>
        {ours.map(({ g, lead, status, managers }) => (
          <div key={g.id} className={`nfl-game ${g.state}`}>
            <div className="nfl-score">
              {[
                { team: g.away, score: g.awayScore, lost: lead > 0, when: { weekday: 'short' } as const },
                { team: g.home, score: g.homeScore, lost: lead < 0, when: { hour: 'numeric', minute: '2-digit' } as const },
              ].map((side) => (
                <div key={side.team} className={side.lost ? 'behind' : ''}>
                  <TeamMark team={side.team} />
                  <span>{side.team}</span>
                  {/* Before kickoff, the day and time go where the score will be. */}
                  {g.state === 'pre' ? <time dateTime={g.kickoff}>{new Date(g.kickoff).toLocaleString(undefined, side.when).replace(/:00(?=\s?[AP]M)/, '')}</time> : <b>{side.score ?? ''}</b>}
                </div>
              ))}
              {g.state !== 'pre' && (
                <small>
                  {g.state === 'in' && <span className="game-dot" aria-hidden="true" />}
                  {status}
                </small>
              )}
            </div>
            <div className="nfl-ours">
              {managers.map(({ team, players }) => (
                <div key={team.id} className={team.id === myTeamId ? 'mine' : ''}>
                  <span className="nfl-manager">
                    <TeamAvatar team={team} size={18} />
                    <strong>{managerOf(team)}</strong>
                  </span>
                  <span className="nfl-players">
                    {players.map((p) => (
                      <span key={p.id}>
                        <Headshot player={p} size={18} />
                        <span>{p.name}</span>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {quiet.length > 0 && (
        <div className="nfl-quiet">
          {ours.length > 0 && <h3>No league starters</h3>}
          <ul>
            {quiet.map(({ g, status }) => (
              <li key={g.id} className={g.state}>
                <b>
                  {g.away} {g.awayScore ?? '@'} {g.homeScore != null && '· '}
                  {g.home} {g.homeScore ?? ''}
                </b>
                <span>{status}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
