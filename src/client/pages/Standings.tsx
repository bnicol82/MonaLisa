import { useEffect, useMemo, useState } from 'react';
import { DraftIcon } from '../components/DraftArt';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Camera, ChevronRight, Gift, ListOrdered, Printer, Share2 } from 'lucide-react';
import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Loading, TeamAvatar } from '../components/ui';
import { PlayerRow } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { CountUp } from '../components/CountUp';
import { RecapSheet } from '../components/RecapCard';
import { WrappedSheet } from '../components/WrappedCard';
import type { LeagueDetail, PlayerInfo, ScoresResponse, TeamSummary } from '../../shared/types';
import { STARTER_SLOTS } from '../../shared/rules';
import { fmtPoints, fmtPts1 } from '../format';

export function StandingsPage() {
  const { league } = useLeague();
  const scores = useApi<ScoresResponse>(`/leagues/${league.id}/scores`, 2 * 60_000);
  const [week, setWeek] = useState<number | null>(null);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const [recapOpen, setRecapOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const lockedWeeks = scores.data?.weeks.filter((w) => w.locked) ?? [];

  useEffect(() => {
    if (week == null && lockedWeeks.length) setWeek(lockedWeeks[lockedWeeks.length - 1].week);
  }, [lockedWeeks, week]);

  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);

  if (scores.error) return <ErrorNote error={scores.error} />;
  if (!scores.data) return <Loading />;
  const data = scores.data;
  const anyPoints = data.standings.some((s) => s.total !== 0);
  const anyLive = data.weeks.some((w) => w.live);

  return (
    <div className="stack">
      {league.draftStatus !== 'complete' && <DraftCallout league={league} />}
      {league.nextLeagueId ? (
        <Link to={`/l/${league.nextLeagueId}`} className="callout row season-callout" style={{ gap: 10 }}>
          <span className="grow">
            🏆 <strong>The {league.season + 1} season is set up.</strong> Same league, fresh draft.
          </span>
          <span className="btn btn-small btn-gold">Go</span>
        </Link>
      ) : (
        data.weeks.length > 0 &&
        data.weeks.every((w) => w.locked && !w.live) && (
          <Link to="history" className="callout row season-callout" style={{ gap: 10 }}>
            <span className="grow">
              🏆 <strong>That’s a wrap on {league.season}.</strong>{' '}
              {league.isCommissioner ? `Run it back for ${league.season + 1}: same league, fresh draft.` : 'See the trophy room.'}
            </span>
            <span className="btn btn-small btn-gold">{league.isCommissioner ? 'Run it back' : 'Open'}</span>
          </Link>
        )
      )}
      {league.waivers.open && <WaiverCallout league={league} teamById={teamById} />}
      {league.tradesWaiting > 0 && (
        <Link to="trades" className="callout row trade-callout" style={{ gap: 10 }}>
          <span className="grow">
            🤝 <strong>{league.tradesWaiting === 1 ? 'A trade is' : `${league.tradesWaiting} trades are`} waiting on you.</strong>
          </span>
          <span className="btn btn-small btn-gold">Open</span>
        </Link>
      )}
      {data.warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}

      {anyPoints && <Podium league={league} data={data} teamById={teamById} />}

      <Card
        className="flush"
        title={anyPoints ? 'Leaderboard' : data.projected ? `Projected · ${labelFor(data, data.projected.week)}` : 'The gallery'}
        actions={anyLive ? <span className="pill-live">Live</span> : <span className="muted small">Total points</span>}
      >
        <Leaderboard league={league} data={data} teamById={teamById} ranked={anyPoints} />
      </Card>
      {league.draftStatus === 'complete' && (
        <Link to={`/l/${league.id}/paths`} className="card paths-cta">
          <span style={{ fontSize: 28 }} aria-hidden="true">
            🛣️
          </span>
          <span className="grow">
            <strong>Playoff paths & title odds</strong>
            <span className="small muted block">Who can still win, best cases, and which NFL games matter to whom.</span>
          </span>
          <ChevronRight size={18} />
        </Link>
      )}
      {league.draftStatus === 'complete' && (
        <div className="row" style={{ gap: 8 }}>
          <Link className="btn btn-ghost btn-small grow" to={`/l/${league.id}/boards?view=standings`}>
            <Printer size={15} /> Standings picture
          </Link>
          <Link className="btn btn-ghost btn-small grow" to={`/l/${league.id}/boards?view=rosters`}>
            <Printer size={15} /> All rosters board
          </Link>
        </div>
      )}

      {lockedWeeks.length > 0 && (
        <button className="btn btn-gold btn-block recap-open" onClick={() => setRecapOpen(true)}>
          <Camera size={18} /> {labelFor(data, week ?? lockedWeeks[lockedWeeks.length - 1]!.week)} recap card
        </button>
      )}
      <RecapSheet league={league} open={recapOpen} onClose={() => setRecapOpen(false)} week={week} />
      {lockedWeeks.length > 0 && league.myTeamId != null && (
        <button className="btn btn-ghost btn-block" onClick={() => setWrappedOpen(true)}>
          <Gift size={18} /> Your season Wrapped
        </button>
      )}
      <WrappedSheet league={league} teamId={league.myTeamId} open={wrappedOpen} onClose={() => setWrappedOpen(false)} />

      {week != null && <Awards data={data} week={week} teamById={teamById} />}

      {lockedWeeks.length > 0 && week != null && (
        <>
          <div className="section-title">
            <h2>Lineups</h2>
          </div>
          <div className="week-strip" role="tablist" aria-label="Week">
            {lockedWeeks.map((w) => (
              <button key={w.week} role="tab" aria-selected={w.week === week} className={`week-chip ${w.week === week ? 'on' : ''}`} onClick={() => setWeek(w.week)}>
                <span>{w.label}</span>
                <strong>{w.live ? <span className="next">Live</span> : 'Final'}</strong>
              </button>
            ))}
          </div>
          <div className="lineup-grid">
            {data.standings.map((row) => {
              const team = teamById.get(row.teamId);
              const tw = data.teamWeeks.find((x) => x.teamId === row.teamId && x.week === week);
              if (!team || !tw) return null;
              return (
                <div key={team.id} className="lineup-card">
                  <Link to={`team/${team.id}`} className="lineup-card-head" style={{ color: 'var(--text)' }}>
                    <TeamAvatar team={team} size={30} />
                    <strong className="grow ellipsis">{team.name}</strong>
                    <span className="total">{fmtPoints(tw.total)}</span>
                  </Link>
                  {tw.starters.map((s) => {
                    const p = s.playerId ? data.players[s.playerId] : null;
                    return p ? (
                      <PlayerRow
                        key={s.slot}
                        player={p}
                        onClick={() => setSheetPlayer(p)}
                        leading={<span className={`slot-tag ${s.slot === 0 ? 'sf' : ''}`}>{s.slot === 0 ? 'SUPER FLEX' : 'FLEX'}</span>}
                        stats={[{ label: 'pts', value: s.points, kind: s.points >= 20 ? 'hot' : undefined }]}
                      />
                    ) : (
                      <div key={s.slot} className="player-row">
                        <span className="slot-tag">{STARTER_SLOTS[s.slot].id === 'SUPER_FLEX' ? 'SUPER FLEX' : 'FLEX'}</span>
                        <span className="empty-slot">Empty slot</span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </>
      )}
      <p className="muted small">
        Updated {new Date(data.updatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · weeks score once their lineups lock.
      </p>
      <PlayerSheet league={league} player={sheetPlayer} onClose={() => setSheetPlayer(null)} />
    </div>
  );
}

function labelFor(data: ScoresResponse, week: number): string {
  return data.weeks.find((w) => w.week === week)?.label ?? `Week ${week}`;
}

function DraftCallout({ league }: { league: LeagueDetail }) {
  const drafting = league.draftStatus === 'drafting';
  const open = league.maxTeams - league.teams.length;
  return (
    <Card className="glow">
      <div className="row">
        <DraftIcon size={46} live={drafting} />
        <div className="grow">
          <h2>{drafting ? 'The draft is live!' : 'Draft day is coming'}</h2>
          <p className="small muted">
            {drafting
              ? 'Picks are flying. Jump in before you’re on the clock.'
              : open > 0
                ? `${league.teams.length} of ${league.maxTeams} managers are in. Invite ${open} more, or start when you’re ready.`
                : 'Everyone’s in. The commissioner can start the draft any time.'}
          </p>
        </div>
      </div>
      <div className="row wrap">
        {league.teams.map((t) => (
          <TeamAvatar key={t.id} team={t} size={34} />
        ))}
      </div>
      <Link className="btn btn-gold btn-block" to="draft">
        <ListOrdered size={18} /> {drafting ? 'Enter the draft room' : 'Go to the draft room'}
      </Link>
    </Card>
  );
}

function Podium({ league, data, teamById }: { league: LeagueDetail; data: ScoresResponse; teamById: Map<number, TeamSummary> }) {
  const top = data.standings.slice(0, 3);
  if (top.length < 2) return null;
  const order = top.length === 3 ? [top[1], top[0], top[2]] : [top[1], top[0]];
  return (
    <Card>
      <div className="podium">
        {order.map((row) => {
          const team = teamById.get(row.teamId);
          if (!team) return <span key={row.teamId} />;
          const place = data.standings.indexOf(row) + 1;
          return (
            <Link key={row.teamId} to={`team/${team.id}`} className={`podium-spot p${place}`}>
              {place === 1 && (
                <span className="crown" aria-hidden="true">
                  👑
                </span>
              )}
              <TeamAvatar team={team} size={place === 1 ? 64 : 50} ring={place === 1 || team.id === league.myTeamId} />
              <span className="who">{team.name}</span>
              <span className="pts">
                <CountUp value={row.total} decimals={1} />
              </span>
              <span className="podium-block">{place}</span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

function Leaderboard({
  league,
  data,
  teamById,
  ranked,
}: {
  league: LeagueDetail;
  data: ScoresResponse;
  teamById: Map<number, TeamSummary>;
  ranked: boolean;
}) {
  const locked = data.weeks.filter((w) => w.locked);
  // Where each team ranked before the latest locked week, for the movement arrows.
  const before = useMemo(() => {
    if (locked.length < 2) return null;
    const last = locked[locked.length - 1].week;
    const prior = data.standings
      .map((r) => ({ teamId: r.teamId, total: r.total - (r.weeks[last] ?? 0) }))
      .sort((a, b) => b.total - a.total);
    return new Map(prior.map((r, i) => [r.teamId, i + 1]));
  }, [data, locked]);

  const proj = data.projected?.totals ?? {};
  const rows = ranked
    ? data.standings
    : [...data.standings].sort((a, b) => (proj[b.teamId] ?? 0) - (proj[a.teamId] ?? 0));
  const maxWeek = Math.max(1, ...data.standings.flatMap((r) => locked.map((w) => r.weeks[w.week] ?? 0)));

  if (rows.length === 0) return <Empty emoji="🖼️" title="No teams yet" />;

  return (
    <ol className="leaderboard">
      {rows.map((row, i) => {
        const team = teamById.get(row.teamId);
        if (!team) return null;
        const was = before?.get(row.teamId);
        const delta = was != null ? was - row.rank : 0;
        return (
          <li key={row.teamId}>
            <Link to={`team/${team.id}`} className={`leader ${team.id === league.myTeamId ? 'mine' : ''}`}>
              <span className="rank">{ranked ? row.rank : i + 1}</span>
              <TeamAvatar team={team} size={40} />
              <span className="who">
                <strong>{team.name}</strong>
                <span>
                  {team.managerName}
                  {delta > 0 && (
                    <span className="move up">
                      {' '}
                      <ArrowUp size={12} />
                      {delta}
                    </span>
                  )}
                  {delta < 0 && (
                    <span className="move down">
                      {' '}
                      <ArrowDown size={12} />
                      {-delta}
                    </span>
                  )}
                  {!team.claimed && ' · unclaimed'}
                </span>
                {data.alive?.counts[row.teamId] && <AliveChip phase={data.alive.phase} count={data.alive.counts[row.teamId]!} />}
              </span>
              {locked.length > 0 && (
                <span className="week-bars" aria-hidden="true">
                  {data.weeks.map((w) => (
                    <span
                      key={w.week}
                      className={w.locked ? 'on' : ''}
                      style={{ height: w.locked ? `${Math.max(12, ((row.weeks[w.week] ?? 0) / maxWeek) * 100)}%` : '12%' }}
                    />
                  ))}
                </span>
              )}
              <span className="total">
                {ranked ? fmtPts1(row.total) : fmtPts1(proj[row.teamId] ?? null)}
                <small>{ranked ? (proj[row.teamId] != null ? `proj ${fmtPts1(proj[row.teamId])}` : 'pts') : 'proj'}</small>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

interface Award {
  emoji: string;
  title: string;
  winner: string;
  value: string;
  glow: string;
}

function Awards({ data, week, teamById }: { data: ScoresResponse; week: number; teamById: Map<number, TeamSummary> }) {
  const awards = useMemo(() => weekAwards(data, week, teamById), [data, week, teamById]);
  if (awards.length === 0) return null;
  const w = data.weeks.find((x) => x.week === week);
  return (
    <>
      <div className="section-title">
        <h2>{w?.label} awards</h2>
        <button
          className="icon-btn sm"
          aria-label="Share awards"
          onClick={() => {
            const text = `${w?.label} awards 🖼️\n` + awards.map((a) => `${a.emoji} ${a.title}: ${a.winner} (${a.value})`).join('\n');
            if (navigator.share) void navigator.share({ text }).catch(() => {});
            else void navigator.clipboard?.writeText(text);
          }}
        >
          <Share2 size={16} />
        </button>
      </div>
      <div className="awards">
        {awards.map((a) => (
          <div key={a.title} className="award" style={{ ['--glow-color' as string]: a.glow }}>
            <span className="emoji" aria-hidden="true">
              {a.emoji}
            </span>
            <span className="title">{a.title}</span>
            <span className="winner">{a.winner}</span>
            <span className="value">{a.value}</span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Fun superlatives for one scored week. */
export function weekAwards(data: ScoresResponse, week: number, teamById: Map<number, TeamSummary>): Award[] {
  const rows = data.teamWeeks.filter((tw) => tw.week === week);
  if (rows.length < 2 || rows.every((r) => r.total === 0)) return [];
  const name = (teamId: number) => teamById.get(teamId)?.name ?? 'Someone';
  const byTotal = [...rows].sort((a, b) => b.total - a.total);
  const top = byTotal[0];
  const low = byTotal[byTotal.length - 1];
  const starters = rows.flatMap((r) => r.starters.filter((s) => s.playerId).map((s) => ({ ...s, teamId: r.teamId })));
  const byPoints = [...starters].sort((a, b) => b.points - a.points);
  const mvp = byPoints[0];
  const dud = byPoints[byPoints.length - 1];
  const player = (id: string | null) => (id ? (data.players[id]?.name ?? 'A mystery player') : 'Nobody');
  const margin = byTotal.length > 1 ? top.total - byTotal[1].total : 0;

  const out: Award[] = [
    { emoji: '🖼️', title: 'Masterpiece of the week', winner: name(top.teamId), value: `${fmtPts1(top.total)} pts · won by ${fmtPts1(margin)}`, glow: 'rgba(255, 201, 77, 0.25)' },
  ];
  if (mvp) out.push({ emoji: '⭐', title: 'Renaissance man', winner: player(mvp.playerId), value: `${fmtPts1(mvp.points)} pts for ${name(mvp.teamId)}`, glow: 'rgba(141, 123, 255, 0.3)' });
  out.push({ emoji: '🎨', title: 'Starving artist', winner: name(low.teamId), value: `${fmtPts1(low.total)} pts. There’s always next week.`, glow: 'rgba(79, 184, 255, 0.25)' });
  if (dud && dud !== mvp) out.push({ emoji: '🫠', title: 'Forgery', winner: player(dud.playerId), value: `${fmtPts1(dud.points)} pts for ${name(dud.teamId)}`, glow: 'rgba(255, 93, 115, 0.28)' });
  return out;
}

function WaiverCallout({ league, teamById }: { league: LeagueDetail; teamById: Map<number, TeamSummary> }) {
  const team = league.waivers.onClockTeamId != null ? teamById.get(league.waivers.onClockTeamId) : undefined;
  const mine = team != null && team.id === league.myTeamId;
  const label = league.weeks.find((w) => w.week === league.waivers.week)?.label ?? 'This week';
  return (
    <Link to="players" className={`callout ${mine ? 'callout-gold' : ''}`} style={{ color: 'var(--text)' }}>
      {team && <TeamAvatar team={team} size={36} />}
      <div className="grow">
        <strong>{mine ? 'It’s your waiver turn 🎯' : `${label} waivers are open`}</strong>
        <div className="small muted">{mine ? 'Pick up a player or pass.' : team ? `${team.name} is on the clock.` : ''}</div>
      </div>
      <span className="btn btn-small btn-ghost">{mine ? 'Pick up' : 'View'}</span>
    </Link>
  );
}

/** "7 of 10 alive" (postseason) or "7 of 10 on playoff teams" (before it). */
export function AliveChip({ phase, count }: { phase: 'regular' | 'post' | 'done'; count: { alive: number; total: number } }) {
  if (count.total === 0 || phase === 'done') return null;
  const all = count.alive === count.total;
  const none = count.alive === 0;
  const text = phase === 'post' ? `${count.alive} of ${count.total} alive` : `${count.alive} of ${count.total} on playoff teams`;
  return (
    <span className={`alive-chip ${all ? 'all' : none ? 'none' : ''}`} title={phase === 'post' ? 'Players whose NFL team is still in the playoffs' : 'Players on NFL teams in playoff position'}>
      <span className="alive-dot" aria-hidden="true" />
      {text}
    </span>
  );
}
