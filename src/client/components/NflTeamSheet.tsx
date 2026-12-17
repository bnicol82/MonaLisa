import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useApi } from '../hooks';
import { Sheet } from './Sheet';
import { Empty, ErrorNote, Loading, Segmented } from './ui';
import { NewsList } from './News';
import { Headshot, InjuryTag } from './PlayerRow';
import { NflLogo, nflTeamName } from '../nfl';
import { NFL_TEAMS, espnTeam } from '../../shared/nfl';
import { fmtRecord } from '../../shared/standings';
import { weekShortLabel } from '../../shared/weeks';
import type { LeagueDetail, NflScheduleItem, NflTeamDetail, PlayerInfo } from '../../shared/types';

type Tab = 'schedule' | 'roster' | 'stats' | 'injuries' | 'news';

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/** "Sun, 11/15" from Sleeper's "2026-11-15" (a calendar date, not a moment). */
export function fmtGameDate(date: string | null): string {
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'numeric', day: 'numeric' });
}

/** "B. Purdy" */
const shortName = (name: string) => {
  const [first, ...rest] = name.split(' ');
  return rest.length ? `${first![0]}. ${rest.join(' ')}` : name;
};

/** One NFL team: schedule and results, depth chart, season stats and injury report. */
export function NflTeamSheet({
  league,
  team,
  onClose,
  onPlayer,
}: {
  league: LeagueDetail;
  team: string | null;
  onClose: () => void;
  onPlayer: (p: PlayerInfo) => void;
}) {
  const detail = useApi<NflTeamDetail>(team ? `/leagues/${league.id}/nfl/teams/${team}` : null);
  const [tab, setTab] = useState<Tab>('schedule');
  useEffect(() => setTab('schedule'), [team]);
  const info = team ? NFL_TEAMS[team] : undefined;
  const d = detail.data;
  const owner = (playerId: string) => {
    const id = d?.owners[playerId];
    return id != null ? league.teams.find((t) => t.id === id) : undefined;
  };

  return (
    <Sheet open={team != null} onClose={onClose} title={info ? `${info.city} ${info.name}` : team}>
      {team && (
        <div className="stack">
          <div className="nfl-team-head">
            <NflLogo team={team} size={54} />
            <div className="grow" style={{ minWidth: 0 }}>
              {d ? (
                <>
                  <strong className="nfl-team-record">
                    {fmtRecord(d.row.record)} · {ordinal(d.row.divRank)} {d.row.division}
                  </strong>
                  <div className="small muted">
                    {d.mark ? d.mark.label : d.row.outIn ? `Out · ${d.row.outIn === 'Regular season' ? 'missed the playoffs' : d.row.outIn}` : d.row.clinch === 'e' ? 'Eliminated' : `${ordinal(d.row.rank)} in the ${d.row.conference}`}
                  </div>
                </>
              ) : (
                <span className="small muted">Loading…</span>
              )}
            </div>
            {espnTeam(team) && (
              <a className="btn btn-small btn-ghost" href={espnTeam(team)!.url} target="_blank" rel="noreferrer">
                ESPN <ExternalLink size={13} />
              </a>
            )}
          </div>
          <Segmented
            label="Team details"
            fill
            value={tab}
            onChange={setTab}
            options={[
              { value: 'schedule', label: 'Schedule' },
              { value: 'roster', label: 'Roster' },
              { value: 'stats', label: 'Stats' },
              { value: 'injuries', label: 'Injuries' },
              { value: 'news', label: 'News' },
            ]}
          />
          <ErrorNote error={detail.error} />
          {tab === 'news' ? (
            <NewsList path={`/leagues/${league.id}/nfl/teams/${team}/news`} />
          ) : !d ? (
            !detail.error && <Loading label="Scouting the team…" />
          ) : tab === 'schedule' ? (
            <Schedule items={d.schedule} />
          ) : tab === 'roster' ? (
            d.depth.length === 0 ? (
              <Empty emoji="📋" title="No depth chart yet" />
            ) : (
              <div className="depth-wrap">
                <table className="depth-grid">
                  <thead>
                    <tr>
                      <th />
                      <th>Starter</th>
                      <th>2nd</th>
                      <th>3rd</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.depth.map((slot) => (
                      <tr key={slot.slot}>
                        <th className={`depth-slot pos-text-${slot.slot.replace(/\d/, '')}`}>{slot.slot}</th>
                        {[0, 1, 2].map((i) => {
                          const e = slot.players[i];
                          if (!e) return <td key={i} />;
                          const [first, ...rest] = e.player.name.split(' ');
                          const o = owner(e.player.id);
                          return (
                            <td key={i}>
                              <button type="button" className="depth-cell" onClick={() => onPlayer(e.player)}>
                                <span className="tiny muted ellipsis">
                                  {first}
                                  {e.age != null ? ` · ${e.age}` : ''}
                                </span>
                                <strong className="ellipsis">{rest.join(' ') || first}</strong>
                                <span className="row" style={{ gap: 4 }}>
                                  <InjuryTag injury={e.player.injury} />
                                  {o && <span className="tag tag-owner">{o.name}</span>}
                                </span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : tab === 'stats' ? (
            d.stats.length === 0 ? (
              <Empty emoji="📊" title="No stats yet" />
            ) : (
              d.stats.map((table) => (
                <section key={table.key} className="stack-sm">
                  <h3>{table.title}</h3>
                  <div className="table-scroll">
                    <table className="stat-table">
                      <thead>
                        <tr>
                          <th className="sticky-col">Player</th>
                          {table.columns.map((c) => (
                            <th key={c}>{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {table.rows.map((r) => (
                          <tr key={r.player.id}>
                            <td className="sticky-col">
                              <button type="button" className="stat-player" onClick={() => onPlayer(r.player)}>
                                <Headshot player={r.player} size={28} />
                                <span className="ellipsis">{shortName(r.player.name)}</span>
                                <span className={`pos-text-${r.player.position} tiny`}>{r.player.position}</span>
                              </button>
                            </td>
                            {r.values.map((v, i) => (
                              <td key={i}>{v}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))
            )
          ) : d.injuries.length === 0 ? (
            <Empty emoji="💪" title="No injuries reported" />
          ) : (
            <ul className="list">
              {d.injuries.map((inj) => (
                <li key={inj.player.id}>
                  <button type="button" className="inj-row" onClick={() => onPlayer(inj.player)}>
                    <Headshot player={inj.player} size={38} />
                    <span className="grow" style={{ minWidth: 0 }}>
                      <span className="row" style={{ gap: 6 }}>
                        <strong className="ellipsis">{inj.player.name}</strong>
                        <span className={`pos-text-${inj.player.position} tiny`}>{inj.player.position}</span>
                      </span>
                      <span className="small muted">
                        {[inj.bodyPart, inj.practice ? `Practice: ${inj.practice}` : null].filter(Boolean).join(' · ') || 'No details'}
                      </span>
                      {inj.notes && <span className="tiny faint">{inj.notes}</span>}
                    </span>
                    <span className={`inj-status inj-${inj.status.replace(/\s/g, '')}`}>{inj.status}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="tiny faint" style={{ margin: 0 }}>
            Scores, stats, depth chart and injuries from Sleeper’s free data.
          </p>
        </div>
      )}
    </Sheet>
  );
}

function Schedule({ items }: { items: NflScheduleItem[] }) {
  const next = items.find((i) => i.status !== 'bye' && i.result == null);
  return (
    <ul className="sched">
      {items.map((s) => (
        <li key={`${s.week}-${s.opponent}`} className={`sched-row ${s === next ? 'next' : ''}`}>
          <span className="sched-week">
            <small>{s.week <= 18 ? 'WEEK' : 'PLAYOFFS'}</small>
            <b>{s.week <= 18 ? s.week : weekShortLabel(s.week)}</b>
          </span>
          {s.opponent == null ? (
            <span className="grow muted">Bye week</span>
          ) : (
            <>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="sched-opp">
                  <span className="muted">{s.home ? 'vs' : '@'}</span>
                  <NflLogo team={s.opponent} size={22} />
                  <strong className="ellipsis">{nflTeamName(s.opponent)}</strong>
                  {s.oppRecord && <span className="muted small">({s.oppRecord})</span>}
                </span>
                <span className="tiny faint">{fmtGameDate(s.date).toUpperCase()}</span>
              </span>
              {s.result ? (
                <span className={`sched-result r-${s.result}`}>
                  <b>{s.result}</b> {s.teamPts}-{s.oppPts}
                </span>
              ) : s.status === 'in_game' ? (
                <span className="sched-result live">
                  <b>LIVE</b> {s.teamPts ?? 0}-{s.oppPts ?? 0}
                </span>
              ) : null}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
