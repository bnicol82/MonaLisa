import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Loading, TeamAvatar } from '../components/ui';
import { PlayerRow } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { NflLogo, nflTeamName } from '../nfl';
import { fmtDateTime } from '../format';
import type { PathsGame, PathsGroup, PathsResponse, PathsTeam, PlayerInfo, TeamSummary } from '../../shared/types';

const pct = (n: number) => (n >= 0.995 ? '>99%' : n > 0 && n < 0.005 ? '<1%' : `${Math.round(n * 100)}%`);
const pts = (n: number) => Math.round(n).toLocaleString();

/**
 * Playoff paths: title odds for every team, each team's players lined up by their NFL team's
 * next game, and who's rooting for whom in the next slate.
 */
export function PathsPage() {
  const { league } = useLeague();
  const paths = useApi<PathsResponse>(`/leagues/${league.id}/paths`, 120_000);
  const [teamId, setTeamId] = useState<number | null>(league.myTeamId);
  const [sheet, setSheet] = useState<PlayerInfo | null>(null);
  const teamById = new Map(league.teams.map((t) => [t.id, t]));

  if (paths.error && !paths.data) return <ErrorNote error={paths.error} />;
  if (!paths.data) return <Loading label="Playing out the rest of the season…" />;
  const data = paths.data;
  if (league.draftStatus !== 'complete' || data.teams.every((t) => t.total === 0)) {
    return (
      <Card>
        <Empty emoji="🛣️" title="Paths open after the draft">
          Once rosters are set, this shows every team’s title odds and which NFL games matter to whom.
        </Empty>
      </Card>
    );
  }
  const byOdds = [...data.teams].sort((a, b) => b.titleOdds - a.titleOdds || b.points + b.mean - (a.points + a.mean));
  const shown = data.teams.find((t) => t.teamId === teamId) ?? byOdds[0]!;
  const games = new Map(data.games.map((g) => [g.id, g]));
  const slate = data.games.filter((g) => g.week === data.games[0]?.week && (g.homeTeams.length || g.awayTeams.length));
  const done = data.weeks.length === 0;

  return (
    <div className="stack">
      <Card className="glow">
        <div className="row">
          <span style={{ fontSize: 38 }} aria-hidden="true">
            🛣️
          </span>
          <div className="grow">
            <h2>Playoff paths</h2>
            <p className="small muted">
              {done
                ? 'Every week is locked in: here’s how it finished.'
                : `The rest of the season played out 500 times, using today’s playoff odds and projections for the ${data.weeks.length === 1 ? 'last week' : `${data.weeks.length} weeks left`}. Best case: every one of a team’s NFL teams wins out.`}
            </p>
          </div>
        </div>
      </Card>

      <Card className="flush" title="Title odds" actions={<span className="muted small">Tap a team</span>}>
        <div className="paths-odds">
          {byOdds.map((t) => {
            const team = teamById.get(t.teamId);
            if (!team) return null;
            return (
              <button
                key={t.teamId}
                type="button"
                className={`paths-odds-row ${t.teamId === shown.teamId ? 'on' : ''} ${t.teamId === league.myTeamId ? 'mine' : ''}`}
                onClick={() => setTeamId(t.teamId)}
              >
                <TeamAvatar team={team} size={34} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong className="ellipsis block">{team.name}</strong>
                  <span className="tiny muted block">
                    {pts(t.points)} now · ~{pts(t.points + t.mean)} final · {t.alive}/{t.total} still playing
                  </span>
                  <span className="odds-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, t.titleOdds * 100)}%` }} />
                  </span>
                </span>
                <strong className="odds-pct">{pct(t.titleOdds)}</strong>
              </button>
            );
          })}
        </div>
      </Card>

      <TeamPath team={teamById.get(shown.teamId)} path={shown} data={data} games={games} onPlayer={setSheet} mine={shown.teamId === league.myTeamId} />

      {slate.length > 0 && (
        <Card title={`Who’s rooting for whom · ${slate[0]!.label}`}>
          <div className="stack-sm">
            {slate.map((g) => (
              <RootingGame key={g.id} game={g} teamById={teamById} myTeamId={league.myTeamId} data={data} />
            ))}
          </div>
        </Card>
      )}
      <p className="tiny faint center">
        Odds are a guide, not a promise: playoff chances come from the NFL standings and each team’s record.{' '}
        <Link to={`/l/${league.id}/playoffs`}>NFL playoff picture</Link>
      </p>
      <PlayerSheet league={league} player={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}

function TeamPath({
  team,
  path,
  data,
  games,
  onPlayer,
  mine,
}: {
  team: TeamSummary | undefined;
  path: PathsTeam;
  data: PathsResponse;
  games: Map<string, PathsGame>;
  onPlayer: (p: PlayerInfo) => void;
  mine: boolean;
}) {
  if (!team) return null;
  return (
    <Card
      className="flush"
      title={
        <span className="row" style={{ gap: 8, minWidth: 0 }}>
          <TeamAvatar team={team} size={26} />
          <span className="ellipsis">{mine ? 'Your path' : `${team.name}’s path`}</span>
        </span>
      }
    >
      <div className="paths-stats">
        <span>
          <b>{pts(path.points)}</b>
          <small>So far</small>
        </span>
        <span>
          <b>{pts(path.points + path.mean)}</b>
          <small>Likely final</small>
        </span>
        <span>
          <b>
            {pts(path.points + path.low)}–{pts(path.points + path.high)}
          </b>
          <small>Range</small>
        </span>
        <span className="best">
          <b>{pts(path.points + path.ceiling)}</b>
          <small>Best case</small>
        </span>
      </div>
      <div className="stack-sm" style={{ padding: '4px 8px 10px' }}>
        {path.groups.map((g) => (
          <div key={`${g.kind}-${g.gameId ?? g.nflTeam}`} className={`paths-group ${g.kind}`}>
            <GroupHead group={g} games={games} data={data} />
            {g.playerIds.map((id) => {
              const p = data.players[id];
              return p ? (
                <PlayerRow
                  key={id}
                  player={p}
                  onClick={() => onPlayer(p)}
                  state={g.kind === 'out' ? 'dim' : undefined}
                  stats={[
                    { label: 'PTS/G', value: p.perGame, kind: 'proj' },
                    { label: 'MAX G', value: p.maxGames, kind: 'games' },
                  ]}
                />
              ) : null;
            })}
          </div>
        ))}
      </div>
    </Card>
  );
}

function GroupHead({ group, games, data }: { group: PathsGroup; games: Map<string, PathsGame>; data: PathsResponse }) {
  if (group.kind === 'game' && group.gameId) {
    const g = games.get(group.gameId);
    if (!g) return null;
    const live = g.status === 'in_game';
    return (
      <div className="paths-group-head">
        <NflLogo team={g.away} size={22} />
        <strong>
          {g.away} @ {g.home}
        </strong>
        <NflLogo team={g.home} size={22} />
        <span className="grow tiny muted ellipsis">
          {g.label}
          {g.date ? ` · ${fmtDateTime(g.date)}` : ''}
        </span>
        {live && <span className="pill-live">Live</span>}
      </div>
    );
  }
  const team = group.nflTeam ?? '';
  const n = data.nfl[team];
  const text =
    group.kind === 'bye'
      ? 'Bye this round: back for the Divisional round'
      : group.kind === 'tbd'
        ? n && n.playoffChance < 1
          ? `${Math.round(n.playoffChance * 100)}% to make the playoffs · opponent not set`
          : 'In the playoffs · opponent not set yet'
        : 'Season over: no games left';
  return (
    <div className="paths-group-head">
      {team && <NflLogo team={team} size={22} />}
      <strong>{team ? nflTeamName(team) : 'No team'}</strong>
      <span className="grow tiny muted">{text}</span>
    </div>
  );
}

function RootingGame({
  game,
  teamById,
  myTeamId,
  data,
}: {
  game: PathsGame;
  teamById: Map<number, TeamSummary>;
  myTeamId: number | null;
  data: PathsResponse;
}) {
  const side = (teams: PathsGame['homeTeams']) =>
    teams.length === 0 ? (
      <span className="tiny faint">Nobody</span>
    ) : (
      teams.map((t) => {
        const team = teamById.get(t.teamId);
        if (!team) return null;
        const names = t.playerIds.map((id) => data.players[id]?.name.split(' ').slice(-1)[0]).join(', ');
        return (
          <span key={t.teamId} className={`root-chip ${t.teamId === myTeamId ? 'mine' : ''}`} title={`${team.name}: ${names}`}>
            <TeamAvatar team={team} size={18} />
            <span className="ellipsis">{names}</span>
          </span>
        );
      })
    );
  const clash = game.homeTeams.length > 0 && game.awayTeams.length > 0;
  return (
    <div className="rooting">
      <div className="rooting-head">
        <NflLogo team={game.away} size={24} />
        <strong>{game.away}</strong>
        <span className="faint">@</span>
        <strong>{game.home}</strong>
        <NflLogo team={game.home} size={24} />
        <span className="grow tiny muted ellipsis">{game.date ? fmtDateTime(game.date) : ''}</span>
        {clash && <span className="tag tag-clash">Showdown</span>}
      </div>
      <div className="rooting-sides">
        <div>{side(game.awayTeams)}</div>
        <div>{side(game.homeTeams)}</div>
      </div>
    </div>
  );
}
