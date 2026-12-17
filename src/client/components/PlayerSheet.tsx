import type { ReactNode } from 'react';
import { useApi } from '../hooks';
import type { LeagueDetail, PlayerDetail, PlayerInfo } from '../../shared/types';
import { weekShortLabel } from '../../shared/weeks';
import { fmtPts1 } from '../format';
import { Sheet } from './Sheet';
import { Headshot, InjuryTag } from './PlayerRow';
import { ErrorNote, Loading, PosBadge, TeamAvatar } from './ui';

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
              <div className="ps-weeks">
                {detail.data.weeks.map((w) => (
                  <div key={w.week} className={`ps-week ${w.projected != null ? 'proj' : ''}`} title={w.label}>
                    <small>{weekShortLabel(w.week)}</small>
                    <b>{w.locked ? fmtPts1(w.points) : w.projected != null ? fmtPts1(w.projected) : '–'}</b>
                    <small>{w.locked ? 'pts' : w.projected != null ? 'proj' : ''}</small>
                  </div>
                ))}
              </div>
              {scored.length > 0 && (
                <p className="small muted">
                  {fmtPts1(total)} points in {scored.length} scored week{scored.length === 1 ? '' : 's'} · avg {fmtPts1(total / scored.length)}
                </p>
              )}
              {actions ? <div className="row wrap end">{actions(detail.data)}</div> : null}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
