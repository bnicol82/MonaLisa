import { useSeedNotes } from '../nfl';
import type { ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { useApi } from '../hooks';
import type { LeagueDetail, PlayerDetail, PlayerInfo, PlayerProfile } from '../../shared/types';
import { weekShortLabel } from '../../shared/weeks';
import { fmtAgo, fmtCount, fmtHeight, fmtPts1, fmtSeason } from '../format';
import { Sheet } from './Sheet';
import { Headshot, InjuryTag } from './PlayerRow';
import { ErrorNote, Loading, PosBadge, TeamAvatar } from './ui';
import { NewsList } from './News';

/** Tap-a-player details: photo, status, who owns them, and points week by week. */
export function PlayerSheet({
  league,
  player,
  onClose,
  actions,
}: {
  league: LeagueDetail;
  player: PlayerInfo | null;
  onClose: () => void;
  actions?: (detail: PlayerDetail) => ReactNode;
}) {
  const detail = useApi<PlayerDetail>(player ? `/leagues/${league.id}/players/${encodeURIComponent(player.id)}` : null);
  const owner = detail.data?.teamId != null ? league.teams.find((t) => t.id === detail.data!.teamId) : null;
  const scored = detail.data?.weeks.filter((w) => w.locked && w.points != null) ?? [];
  // In a week that's under way, a player who hasn't scored yet still shows his projection.
  const showPts = (w: PlayerDetail['weeks'][number]) => w.locked && (w.projected == null || (w.points ?? 0) !== 0);
  const total = scored.reduce((s, w) => s + (w.points ?? 0), 0);

  return (
    <Sheet open={player != null} onClose={onClose}>
      {player && (
        <div className="stack">
          <div className="ps-hero">
            <Headshot player={player} size={84} />
            <div className="stack-sm grow">
              <h2>{player.name}</h2>
              <div className="row wrap">
                <PosBadge position={player.position} />
                <span className="muted">{player.position === 'DEF' ? 'Team defense' : (player.team ?? 'Free agent')}</span>
                <InjuryTag injury={player.injury} />
              </div>
              <div className="row small muted">
                {detail.data ? (
                  owner ? (
                    <>
                      <TeamAvatar team={owner} size={20} /> On <strong className="ellipsis">{owner.name}</strong>
                    </>
                  ) : (
                    <span>🟢 Available</span>
                  )
                ) : null}
              </div>
            </div>
          </div>

          <ErrorNote error={detail.error} />
          {!detail.data && !detail.error ? <Loading label="Fetching the scouting report…" /> : null}

          {detail.data && (
            <>
              <PlayerStatus player={player} profile={detail.data.profile} />
              <SeedLine league={league} team={player.team} />
              {(detail.data.trend.adds != null || detail.data.trend.drops != null) && (
                <div className="ps-trend">
                  {detail.data.trend.adds != null && <span>🔥 Added {fmtCount(detail.data.trend.adds)} times on Sleeper today</span>}
                  {detail.data.trend.drops != null && <span>📉 Dropped {fmtCount(detail.data.trend.drops)} times on Sleeper today</span>}
                </div>
              )}
              <div className="ps-weeks">
                {detail.data.weeks.map((w) => (
                  <div key={w.week} className={`ps-week ${w.projected != null ? 'proj' : ''}`} title={w.label}>
                    <small>{weekShortLabel(w.week)}</small>
                    <b>{showPts(w) ? fmtPts1(w.points) : w.projected != null ? fmtPts1(w.projected) : '–'}</b>
                    <small>{showPts(w) ? 'pts' : w.projected != null ? 'proj' : ''}</small>
                  </div>
                ))}
              </div>
              {scored.length > 0 && (
                <p className="small muted">
                  {fmtPts1(total)} points in {scored.length} scored week{scored.length === 1 ? '' : 's'} · avg {fmtPts1(total / scored.length)}
                </p>
              )}
              <section className="stack-sm" aria-label="News">
                <h3 className="ps-subhead">News</h3>
                <NewsList path={`/leagues/${league.id}/players/${encodeURIComponent(player.id)}/news`} limit={5} />
              </section>
              <div className="ps-links">
                {detail.data.profile?.newsUpdated != null && <span className="faint">Status from Sleeper · updated {fmtAgo(detail.data.profile.newsUpdated)}</span>}
                <span className="row wrap">
                  {detail.data.profile?.espnId && (
                    <a href={`https://www.espn.com/nfl/player/_/id/${detail.data.profile.espnId}`} target="_blank" rel="noreferrer">
                      ESPN profile <ExternalLink size={13} />
                    </a>
                  )}
                  <a
                    href={`https://news.google.com/search?q=${encodeURIComponent(`"${player.name}" ${player.position === 'DEF' ? 'defense' : 'NFL'}`)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Latest news <ExternalLink size={13} />
                  </a>
                </span>
              </div>
              {actions ? <div className="row wrap end">{actions(detail.data)}</div> : null}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Rest-risk / Wild Card bye note, when the player's NFL team has its seed sorted out. */
function SeedLine({ league, team }: { league: LeagueDetail; team: string | null }) {
  const note = useSeedNotes(league.currentWeek)(team);
  if (!note) return null;
  return (
    <div className="ps-status seed">
      <strong>{note.rest ? '😴 Rest risk in Week 18' : note.bye === 'clinched' ? '🛋 Wild Card bye' : '🛋 Wild Card bye if the seed holds'}</strong>
      <span className="small">{note.text}</span>
    </div>
  );
}

/** Injury and practice status, then quick facts: depth chart, number, age, size, experience. */
function PlayerStatus({ player, profile }: { player: PlayerInfo; profile: PlayerProfile | null }) {
  const hurt = player.injury || profile?.injuryBodyPart || profile?.practice;
  const facts = profile
    ? [
        profile.depthChart && `${profile.depthChart} on the depth chart`,
        profile.number != null && `#${profile.number}`,
        profile.age != null && `${profile.age} yrs`,
        profile.heightIn != null && profile.weightLb != null && `${fmtHeight(profile.heightIn)} · ${profile.weightLb} lb`,
        profile.yearsExp != null && fmtSeason(profile.yearsExp),
        profile.college,
      ].filter((f): f is string => Boolean(f))
    : [];
  if (!hurt && facts.length === 0) return null;
  return (
    <div className="stack-sm">
      {hurt && (
        <div className={`ps-status ${player.injury === 'Questionable' || !player.injury ? 'q' : 'out'}`}>
          <strong>
            🩹 {player.injury ?? 'Injury note'}
            {profile?.injuryBodyPart ? ` · ${profile.injuryBodyPart}` : ''}
          </strong>
          {(profile?.injuryNotes || profile?.injuryStartDate || profile?.practice) && (
            <span className="small">
              {[
                profile?.injuryNotes,
                profile?.practice && `Practice: ${profile.practice}`,
                profile?.injuryStartDate && `since ${fmtDate(profile.injuryStartDate)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>
      )}
      {facts.length > 0 && (
        <div className="ps-facts">
          {facts.map((f) => (
            <span key={f} className="chip">
              {f}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sleeper sends dates like "2026-12-03"; read them as local dates, not UTC midnight. */
function fmtDate(value: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
