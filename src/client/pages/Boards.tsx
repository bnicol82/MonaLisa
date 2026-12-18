/**
 * Printable boards: the draft board, every team's current roster laid out like the draft board,
 * and the standings. Each can be shared as a picture, saved, or printed.
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { useNfl } from '../nfl';
import { Empty, ErrorNote, Loading, Segmented } from '../components/ui';
import { PosterAvatar, PosterFrame, type PosterTheme } from '../components/Poster';
import { fmtPts1 } from '../format';
import { snakeOrder } from '../../shared/draft';
import { STARTER_COUNT } from '../../shared/rules';
import type { DraftState, LeagueDetail, PlayerInfo, ScoresResponse, TeamDetail, TeamSummary } from '../../shared/types';

type Board = 'draft' | 'rosters' | 'standings';
const BOARDS: Board[] = ['draft', 'rosters', 'standings'];

export function BoardsPage() {
  const { league } = useLeague();
  const [params, setParams] = useSearchParams();
  const asked = params.get('view') as Board | null;
  const board: Board = asked && BOARDS.includes(asked) ? asked : league.draftStatus === 'complete' ? 'draft' : 'standings';
  const setBoard = (b: Board) => setParams({ view: b }, { replace: true });

  return (
    <div className="stack">
      <div className="section-title">
        <h2>Boards to print & share</h2>
      </div>
      <Segmented<Board>
        label="Board"
        fill
        value={board}
        onChange={setBoard}
        options={[
          { value: 'draft', label: 'Draft board' },
          { value: 'rosters', label: 'Rosters' },
          { value: 'standings', label: 'Standings' },
        ]}
      />
      {board === 'draft' && <DraftBoardPoster league={league} />}
      {board === 'rosters' && <RostersPoster league={league} />}
      {board === 'standings' && <StandingsPoster league={league} />}
    </div>
  );
}

const COL = 150;
const ROUND_COL = 44;

function PosterHead({ league, title, sub }: { league: LeagueDetail; title: string; sub?: string }) {
  return (
    <header className="poster-head">
      <div>
        <span className="poster-kicker">
          {league.name} · {league.season}
        </span>
        <h1 className="poster-title">{title}</h1>
        {sub && <span className="poster-sub">{sub}</span>}
      </div>
      <span className="poster-brand">🎨 Mona Lisa</span>
    </header>
  );
}

function TeamHeads({ ids, teamById }: { ids: number[]; teamById: Map<number, TeamSummary> }) {
  return (
    <>
      <span />
      {ids.map((id) => {
        const t = teamById.get(id);
        return (
          <span key={id} className="poster-team">
            {t && <PosterAvatar team={t} size={26} />}
            <span className="poster-team-text">
              <strong>{t?.name ?? 'Team'}</strong>
              <small>{t?.managerName}</small>
            </span>
          </span>
        );
      })}
    </>
  );
}

function PlayerCell({ player, top, bottom, out }: { player: PlayerInfo; top?: string; bottom?: string; out?: boolean }) {
  const def = player.position === 'DEF';
  const [first, ...rest] = player.name.split(' ');
  return (
    <span className={`poster-cell pos-${player.position} ${out ? 'out' : ''}`}>
      <span className="pc-first">{def ? player.id : first}</span>
      <span className="pc-last">{def ? 'Defense' : rest.join(' ') || first}</span>
      <span className="pc-meta">
        <span>
          {player.position}
          {player.team && !def ? ` · ${player.team}` : ''}
          {out ? ' · OUT' : ''}
        </span>
        {top && <span>{top}</span>}
      </span>
      {bottom && <span className="pc-pts">{bottom}</span>}
    </span>
  );
}

/** Is this NFL team out of the playoffs (its players are done)? */
function useOut() {
  const { data } = useNfl();
  return (team: string | null | undefined) => !!data && data.phase !== 'regular' && !!team && !(team in data.marks);
}

// ------------------------------------------------------------------ draft board

function DraftBoardPoster({ league }: { league: LeagueDetail }) {
  const draft = useApi<DraftState>(`/leagues/${league.id}/draft`);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);
  if (draft.error) return <ErrorNote error={draft.error} />;
  if (!draft.data) return <Loading />;
  const d = draft.data;
  if (d.status === 'pre' || d.picks.length === 0) return <Empty emoji="📋" title="No picks yet">The draft board fills in as teams pick.</Empty>;
  const n = d.order.length;
  const slots = snakeOrder(d.order, d.rounds);
  const pickByNo = new Map(d.picks.map((p) => [p.pickNo, p]));
  const label = (pickNo: number) => {
    const round = Math.ceil(pickNo / n);
    return `${round}.${String(pickNo - (round - 1) * n).padStart(2, '0')}`;
  };
  const width = ROUND_COL + n * COL + 48;
  return (
    <PosterFrame width={width} fileName={`${league.name} ${league.season} draft board`} title={`${league.name} draft board`}>
      {(theme: PosterTheme) => (
        <div className={`poster ${theme}`} style={{ width }}>
          <PosterHead league={league} title={`${league.season} Draft`} sub={d.status === 'complete' ? `${d.picks.length} picks · ${d.rounds} rounds` : `In progress · ${d.picks.length} of ${slots.length} picks`} />
          <div className="poster-grid" style={{ gridTemplateColumns: `${ROUND_COL - 8}px repeat(${n}, 1fr)` }}>
            <TeamHeads ids={d.order} teamById={teamById} />
            {Array.from({ length: d.rounds }, (_, r) => (
              <DraftRow key={r} round={r + 1} order={d.order} slots={slots} pickByNo={pickByNo} players={d.players} label={label} />
            ))}
          </div>
          <PosterLegend />
        </div>
      )}
    </PosterFrame>
  );
}

function DraftRow({
  round,
  order,
  slots,
  pickByNo,
  players,
  label,
}: {
  round: number;
  order: number[];
  slots: ReturnType<typeof snakeOrder>;
  pickByNo: Map<number, DraftState['picks'][number]>;
  players: Record<string, PlayerInfo>;
  label: (n: number) => string;
}) {
  return (
    <>
      <span className="poster-row-label">R{round}</span>
      {order.map((teamId) => {
        const slot = slots.find((s) => s.round === round && s.teamId === teamId)!;
        const pick = pickByNo.get(slot.pickNo);
        const player = pick ? players[pick.playerId] : null;
        return player ? (
          <PlayerCell key={teamId} player={player} top={`${label(slot.pickNo)}${pick!.auto ? ' · auto' : ''}`} />
        ) : (
          <span key={teamId} className="poster-cell empty">
            {label(slot.pickNo)}
          </span>
        );
      })}
    </>
  );
}

function PosterLegend() {
  return (
    <footer className="poster-legend">
      {['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map((p) => (
        <span key={p} className={`poster-chip pos-${p}`}>
          {p}
        </span>
      ))}
    </footer>
  );
}

// ------------------------------------------------------------------ rosters

const VIA: Record<string, string> = { trade: 'Trade', waivers: 'Waivers', free_agent: 'Free agent' };

function RostersPoster({ league }: { league: LeagueDetail }) {
  const [teams, setTeams] = useState<TeamDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const draft = useApi<DraftState>(`/leagues/${league.id}/draft`);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);
  const out = useOut();

  useEffect(() => {
    let live = true;
    Promise.all(league.teams.map((t) => api<TeamDetail>(`/leagues/${league.id}/teams/${t.id}`)))
      .then((all) => live && setTeams(all))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [league.id, league.teams]);

  if (error || draft.error) return <ErrorNote error={error ?? draft.error} />;
  if (!teams || !draft.data) return <Loading />;
  if (teams.every((t) => t.roster.length === 0)) return <Empty emoji="🫥" title="Rosters are empty">They fill in at the draft.</Empty>;

  const d = draft.data;
  const n = d.order.length || league.teams.length;
  const pickOf = new Map(d.picks.map((p) => [p.playerId, p]));
  const pickLabel = (pickNo: number) => {
    const round = Math.ceil(pickNo / n);
    return `${round}.${String(pickNo - (round - 1) * n).padStart(2, '0')}`;
  };
  // The week lineups are set for (the next one still open), else the last week.
  const sample = teams[0]!.weeks;
  const week = sample.find((w) => !w.closed) ?? sample[sample.length - 1];
  const order = d.order.length ? d.order.filter((id) => teams.some((t) => t.team.id === id)) : teams.map((t) => t.team.id);
  for (const t of teams) if (!order.includes(t.team.id)) order.push(t.team.id);
  const byId = new Map(teams.map((t) => [t.team.id, t]));
  const rows = league.rosterSize;

  /** Each team's players in board order: this week's starters, then the bench. */
  const columns = order.map((id) => {
    const t = byId.get(id)!;
    const w = t.weeks.find((x) => x.week === week?.week);
    const starters = (w?.slots ?? []).slice(0, STARTER_COUNT);
    const startIds = new Set(starters.filter(Boolean) as string[]);
    const bench = t.roster.filter((p) => !startIds.has(p.id));
    const cells: (PlayerInfo | null)[] = [...starters.map((s) => (s ? (t.players[s] ?? t.roster.find((p) => p.id === s) ?? null) : null))];
    while (cells.length < STARTER_COUNT) cells.push(null);
    cells.push(...bench);
    while (cells.length < rows) cells.push(null);
    // Season points each player scored as this team's starter.
    const pts = new Map<string, number>();
    for (const wk of t.weeks) {
      if (!wk.locked) continue;
      for (const s of wk.slots) if (s) pts.set(s, (pts.get(s) ?? 0) + (wk.points[s] ?? 0));
    }
    const via = new Map(t.roster.map((p) => [p.id, p.acquiredVia]));
    return { id, cells, pts, via };
  });
  const width = ROUND_COL + n * COL + 48;
  const rowLabel = (i: number) => (i < STARTER_COUNT ? (i === 0 ? 'SF' : 'FLX') : 'BN');

  return (
    <PosterFrame width={width} fileName={`${league.name} ${league.season} rosters`} title={`${league.name} rosters`}>
      {(theme: PosterTheme) => (
        <div className={`poster ${theme}`} style={{ width }}>
          <PosterHead league={league} title="Rosters" sub={week ? `Lineups for ${week.label} · points as a starter this season` : undefined} />
          <div className="poster-grid" style={{ gridTemplateColumns: `${ROUND_COL - 8}px repeat(${order.length}, 1fr)` }}>
            <TeamHeads ids={order} teamById={teamById} />
            {Array.from({ length: Math.max(rows, ...columns.map((c) => c.cells.length)) }, (_, i) => (
              <RosterRow key={i} label={rowLabel(i)} bench={i === STARTER_COUNT}>
                {columns.map((c) => {
                  const p = c.cells[i];
                  if (!p) return <span key={c.id} className="poster-cell empty">{i < STARTER_COUNT ? 'Empty' : ''}</span>;
                  const pick = pickOf.get(p.id);
                  const via = c.via.get(p.id);
                  const how = via === 'draft' && pick && pick.teamId === c.id ? `Draft ${pickLabel(pick.pickNo)}` : via ? (VIA[via] ?? 'Added') : '';
                  const scored = c.pts.get(p.id);
                  return <PlayerCell key={c.id} player={p} top={how} bottom={scored ? `${fmtPts1(scored)} pts` : undefined} out={out(p.team)} />;
                })}
              </RosterRow>
            ))}
          </div>
          <PosterLegend />
        </div>
      )}
    </PosterFrame>
  );
}

function RosterRow({ label, bench, children }: { label: string; bench: boolean; children: React.ReactNode }) {
  return (
    <>
      <span className={`poster-row-label ${bench ? 'bench-start' : ''}`}>{label}</span>
      {children}
    </>
  );
}

// ------------------------------------------------------------------ standings

function StandingsPoster({ league }: { league: LeagueDetail }) {
  const scores = useApi<ScoresResponse>(`/leagues/${league.id}/scores`);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);
  if (scores.error) return <ErrorNote error={scores.error} />;
  if (!scores.data) return <Loading />;
  const s = scores.data;
  const weeks = s.weeks.filter((w) => w.locked);
  const width = Math.max(640, 420 + weeks.length * 78 + (s.alive ? 80 : 0));
  const live = s.weeks.some((w) => w.live);
  const leader = s.standings[0]?.total ?? 0;
  const latest = weeks[weeks.length - 1];
  const sub = latest ? `After ${latest.label}${live ? ' (games still going)' : ''}` : 'Before week one';

  return (
    <PosterFrame width={width} wide={weeks.length > 3} fileName={`${league.name} ${league.season} standings`} title={`${league.name} standings`}>
      {(theme: PosterTheme) => (
        <div className={`poster ${theme}`} style={{ width }}>
          <PosterHead league={league} title="Standings" sub={sub} />
          <table className="poster-table">
            <thead>
              <tr>
                <th className="rank">#</th>
                <th className="team">Team</th>
                {weeks.map((w) => (
                  <th key={w.week} className="num">
                    {w.label.replace(/^Week /, 'Wk ')}
                  </th>
                ))}
                {s.alive && <th className="num">Alive</th>}
                <th className="num total">Total</th>
                <th className="num">Back</th>
              </tr>
            </thead>
            <tbody>
              {s.standings.map((row) => {
                const t = teamById.get(row.teamId);
                const best = (week: number) => Math.max(...s.standings.map((r) => r.weeks[week] ?? 0));
                const alive = s.alive?.counts[row.teamId];
                return (
                  <tr key={row.teamId} className={row.rank === 1 && leader > 0 ? 'first' : ''}>
                    <td className="rank">{row.rank === 1 && leader > 0 ? '🏆' : row.rank}</td>
                    <td className="team">
                      <span className="poster-team">
                        {t && <PosterAvatar team={t} size={30} />}
                        <span className="poster-team-text">
                          <strong>{t?.name ?? 'Team'}</strong>
                          <small>{t?.managerName}</small>
                        </span>
                      </span>
                    </td>
                    {weeks.map((w) => {
                      const v = row.weeks[w.week] ?? 0;
                      return (
                        <td key={w.week} className={`num ${v > 0 && v === best(w.week) ? 'best' : ''}`}>
                          {fmtPts1(v)}
                        </td>
                      );
                    })}
                    {s.alive && <td className="num">{alive ? `${alive.alive}/${alive.total}` : '–'}</td>}
                    <td className="num total">{fmtPts1(row.total)}</td>
                    <td className="num muted">{leader - row.total <= 0 ? '–' : `−${fmtPts1(leader - row.total)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <footer className="poster-legend">
            <span className="poster-note">Bold = best score that week{s.alive ? ' · Alive = players whose NFL team can still play' : ''}</span>
          </footer>
        </div>
      )}
    </PosterFrame>
  );
}
