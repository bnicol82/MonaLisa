import { useRef } from 'react';
import { Download, Share2 } from 'lucide-react';
import { useAction, useApi } from '../hooks';
import { Sheet } from './Sheet';
import { ErrorNote, Loading, TeamAvatar } from './ui';
import { useToast } from './Toast';
import { cardTeam, cardToFile, download } from './RecapCard';
import { fmtPts1 } from '../format';
import type { LeagueDetail, WrappedResponse } from '../../shared/types';

/** A manager's season in one shareable card. */
export function WrappedSheet({ league, teamId, open, onClose }: { league: LeagueDetail; teamId: number | null; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Season Wrapped">
      {open && teamId != null && <WrappedBody league={league} teamId={teamId} />}
    </Sheet>
  );
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
};

function WrappedBody({ league, teamId }: { league: LeagueDetail; teamId: number }) {
  const wrapped = useApi<WrappedResponse>(`/leagues/${league.id}/wrapped/${teamId}`);
  const card = useRef<HTMLDivElement>(null);
  const action = useAction();
  const toast = useToast();
  if (wrapped.error) return <ErrorNote error={wrapped.error} />;
  if (!wrapped.data) return <Loading label="Wrapping up the season…" />;
  const w = wrapped.data;
  const team = league.teams.find((t) => t.id === teamId);
  const name = (id: number) => league.teams.find((t) => t.id === id)?.name ?? 'A team';
  const player = (id: string) => w.players[id]?.name ?? 'A player';
  const fileName = `${team?.name ?? 'Team'} ${w.season} Wrapped.png`.replace(/[^\w .-]+/g, '');
  const vsAvg = w.total - w.leagueAverage;

  const share = () =>
    action.run(async () => {
      const file = await cardToFile(card.current!, fileName);
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `${team?.name ?? 'My'} ${w.season} Wrapped` });
        } catch (e) {
          if ((e as Error).name !== 'AbortError') throw e;
        }
        return;
      }
      download(file);
      toast('Saved your Wrapped card.');
    });

  return (
    <div className="stack-sm">
      <div className="recap-frame">
        <div ref={card} className="recap-card wrapped-card">
          <div className="recap-head">
            <span className="recap-brand">🎨 Mona Lisa</span>
            <span className="recap-league">{w.leagueName}</span>
          </div>
          <div className="wrapped-hero">
            {team && <TeamAvatar team={cardTeam(team)} size={72} ring />}
            <small>{w.final ? `${w.season} season Wrapped` : `${w.season} Wrapped · so far`}</small>
            <h3 className="ellipsis">{team?.name}</h3>
          </div>
          <div className="wrapped-persona">
            <span aria-hidden="true">{w.persona.emoji}</span>
            <strong>{w.persona.title}</strong>
            <span>{w.persona.line}</span>
          </div>
          <div className="wrapped-stats">
            <div>
              <b>{ordinal(w.rank)}</b>
              <small>of {w.teams}</small>
            </div>
            <div>
              <b>{fmtPts1(w.total)}</b>
              <small>
                pts · {vsAvg >= 0 ? '+' : ''}
                {fmtPts1(vsAvg)} vs avg
              </small>
            </div>
            <div>
              <b>{w.bestWeek ? fmtPts1(w.bestWeek.points) : '–'}</b>
              <small>best week{w.bestWeek ? ` (${w.bestWeek.label})` : ''}</small>
            </div>
          </div>
          <div className="recap-awards">
            {w.mvp && (
              <div className="recap-award">
                <small>⭐ Your MVP{w.firstPick?.playerId === w.mvp.playerId ? ' · 1st pick' : ''}</small>
                <strong>{player(w.mvp.playerId)}</strong>
                <span>{fmtPts1(w.mvp.points)} pts in your lineup</span>
              </div>
            )}
            {w.firstPick && w.firstPick.playerId !== w.mvp?.playerId && (
              <div className="recap-award">
                <small>🥇 First pick</small>
                <strong>{player(w.firstPick.playerId)}</strong>
                <span>
                  #{w.firstPick.pickNo} overall · {fmtPts1(w.firstPick.points)} pts
                </span>
              </div>
            )}
            {w.gem && (
              <div className="recap-award">
                <small>💎 Late-round gem</small>
                <strong>{player(w.gem.playerId)}</strong>
                <span>
                  #{w.gem.pickNo} overall · {fmtPts1(w.gem.points)} pts
                </span>
              </div>
            )}
            <div className="recap-award">
              <small>🪑 Left on the bench</small>
              <strong>{fmtPts1(w.benchPoints)} pts</strong>
              <span>{w.benchPoints === 0 ? 'Perfect lineups. Respect.' : 'Hindsight is 20/20.'}</span>
            </div>
            <div className="recap-award">
              <small>🔧 Roster moves</small>
              <strong>{w.moves}</strong>
              <span>{w.moves === 0 ? 'Loyal to the draft' : w.moves === 1 ? 'One tweak' : 'Adds, drops & trades'}</span>
            </div>
            {w.rival && (
              <div className="recap-award">
                <small>⚔️ Closest rival</small>
                <strong>{name(w.rival.teamId)}</strong>
                <span>{w.rival.gap === 0 ? 'Dead even' : `${fmtPts1(w.rival.gap)} pts apart`}</span>
              </div>
            )}
          </div>
          <div className="recap-foot">
            {w.weeksPlayed} week{w.weeksPlayed === 1 ? '' : 's'} played{w.worstWeek ? ` · low point: ${w.worstWeek.label}, ${fmtPts1(w.worstWeek.points)}` : ''}
          </div>
        </div>
      </div>
      <div className="row">
        <button className="btn btn-primary grow" disabled={action.busy} onClick={() => void share()}>
          <Share2 size={18} /> {action.busy ? 'Painting…' : 'Share my Wrapped'}
        </button>
        <button
          className="icon-btn"
          aria-label="Save image"
          disabled={action.busy}
          onClick={() => void action.run(async () => download(await cardToFile(card.current!, fileName)))}
        >
          <Download size={18} />
        </button>
      </div>
      <ErrorNote error={action.error} />
    </div>
  );
}
