import { useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { useApi, useAction } from '../hooks';
import { Sheet } from './Sheet';
import { ErrorNote, Loading, TeamAvatar } from './ui';
import { useToast } from './Toast';
import { fmtPts1 } from '../format';
import type { LeagueDetail, RecapResponse, TeamSummary } from '../../shared/types';

/** The week-in-review card, as a sheet with share and save buttons. */
export function RecapSheet({ league, open, onClose, week }: { league: LeagueDetail; open: boolean; onClose: () => void; week: number | null }) {
  return (
    <Sheet open={open} onClose={onClose} title="Week recap">
      {open && <RecapBody league={league} initialWeek={week} />}
    </Sheet>
  );
}

function RecapBody({ league, initialWeek }: { league: LeagueDetail; initialWeek: number | null }) {
  const [week, setWeek] = useState<number | null>(initialWeek);
  const recap = useApi<RecapResponse>(`/leagues/${league.id}/recap${week != null ? `?week=${week}` : ''}`);
  const card = useRef<HTMLDivElement>(null);
  const action = useAction();
  const toast = useToast();

  if (recap.error) return <ErrorNote error={recap.error} />;
  if (!recap.data) return <Loading label="Painting the recap…" />;
  const data = recap.data;
  const fileName = `${league.name} ${data.label} recap.png`.replace(/[^\w .-]+/g, '');

  const image = () => cardToFile(card.current!, fileName);

  const share = () =>
    action.run(async () => {
      const file = await image();
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `${league.name} · ${data.label} recap` });
        } catch (e) {
          if ((e as Error).name !== 'AbortError') throw e;
        }
        return;
      }
      download(file);
      toast('Saved the recap image.');
    });

  return (
    <div className="stack-sm">
      {data.weeks.length > 1 && (
        <div className="week-strip" role="tablist" aria-label="Week">
          {data.weeks.map((w) => (
            <button key={w.week} role="tab" aria-selected={w.week === data.week} className={`week-chip ${w.week === data.week ? 'on' : ''}`} onClick={() => setWeek(w.week)}>
              <span>{w.label}</span>
            </button>
          ))}
        </div>
      )}
      <div className="recap-frame">
        <RecapCard ref={card} league={league} data={data} />
      </div>
      <div className="row">
        <button className="btn btn-primary grow" disabled={action.busy} onClick={() => void share()}>
          <Share2 size={18} /> {action.busy ? 'Painting…' : 'Share to the group chat'}
        </button>
        <button
          className="icon-btn"
          aria-label="Save image"
          disabled={action.busy}
          onClick={() => void action.run(async () => download(await image()))}
        >
          <Download size={18} />
        </button>
      </div>
      <ErrorNote error={action.error} />
    </div>
  );
}

/** Draw a card into a PNG file. The image library loads only when someone shares or saves. */
export async function cardToFile(node: HTMLElement, fileName: string): Promise<File> {
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(node, {
    pixelRatio: 3,
    cacheBust: true,
    backgroundColor: '#0a0c15',
    // Pictures from other sites can't go into the image; skip them.
    filter: (el) => !(el instanceof HTMLImageElement && !el.src.startsWith(location.origin)),
  });
  if (!blob) throw new Error('Couldn’t draw the card. Try again.');
  return new File([blob], fileName, { type: 'image/png' });
}

export function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Sleeper avatars live on another site and can't be drawn into the image: use initials there. */
export const cardTeam = (t: TeamSummary): TeamSummary => (t.logo === 'sleeper' ? { ...t, logo: 'initials' } : t);

function RecapCard({ league, data, ref }: { league: LeagueDetail; data: RecapResponse; ref: React.Ref<HTMLDivElement> }) {
  const team = (id: number) => league.teams.find((t) => t.id === id);
  const name = (id: number) => team(id)?.name ?? 'A team';
  const player = (id: string) => data.players[id]?.name ?? 'A player';
  const top = data.teams[0];
  const last = data.teams.length > 1 ? data.teams[data.teams.length - 1] : null;
  const winner = top ? team(top.teamId) : undefined;
  const scored = data.teams.some((t) => t.points !== 0);

  return (
    <div ref={ref} className="recap-card">
      <div className="recap-head">
        <span className="recap-brand">🎨 Mona Lisa</span>
        <span className="recap-league">{league.name}</span>
      </div>
      <h3 className="recap-title">
        {data.label} <span>recap</span>
      </h3>
      {!data.final && <span className="recap-badge">Still in progress</span>}

      {!scored && <p className="recap-empty">No points yet. Check back once the games kick off. 🏈</p>}

      {scored && winner && top && (
        <div className="recap-winner">
          <TeamAvatar team={cardTeam(winner)} size={64} ring />
          <div className="grow" style={{ minWidth: 0 }}>
            <small>👑 Top score</small>
            <strong className="ellipsis">{winner.name}</strong>
            <span className="recap-big">{fmtPts1(top.points)}</span>
          </div>
        </div>
      )}

      <ol className="recap-board">
        {data.teams.map((t, i) => {
          const tm = team(t.teamId);
          const move = t.prevRank != null ? t.prevRank - t.rank : 0;
          return (
            <li key={t.teamId}>
              <span className="recap-pos">{i + 1}</span>
              {tm && <TeamAvatar team={cardTeam(tm)} size={24} />}
              <span className="grow ellipsis">{name(t.teamId)}</span>
              <span className="recap-pts">{fmtPts1(t.points)}</span>
              <span className={`recap-move ${move > 0 ? 'up' : move < 0 ? 'down' : ''}`}>
                {move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : `#${t.rank}`}
              </span>
            </li>
          );
        })}
      </ol>

      {scored && (
      <div className="recap-awards">
        {data.mvp && (
          <div className="recap-award">
            <small>⭐ MVP</small>
            <strong>{player(data.mvp.playerId)}</strong>
            <span>
              {fmtPts1(data.mvp.points)} pts for {name(data.mvp.teamId)}
            </span>
          </div>
        )}
        {data.benchBlunder && (
          <div className="recap-award">
            <small>🪑 Bench blunder</small>
            <strong>{player(data.benchBlunder.benchId)}</strong>
            <span>
              {fmtPts1(data.benchBlunder.benchPoints)} on {name(data.benchBlunder.teamId)}’s bench while {player(data.benchBlunder.starterId)} scored{' '}
              {fmtPts1(data.benchBlunder.starterPoints)}
            </span>
          </div>
        )}
        {data.closest && (
          <div className="recap-award">
            <small>📸 Photo finish</small>
            <strong>{name(data.closest.teamIds[0])}</strong>
            <span>
              {data.closest.gap === 0
                ? `tied ${name(data.closest.teamIds[1])} exactly`
                : `edged ${name(data.closest.teamIds[1])} by ${fmtPts1(data.closest.gap)}`}
            </span>
          </div>
        )}
        {data.riser ? (
          <div className="recap-award">
            <small>🚀 Biggest climb</small>
            <strong>{name(data.riser.teamId)}</strong>
            <span>
              #{data.riser.from} → #{data.riser.to} in the standings
            </span>
          </div>
        ) : (
          last && top && last.points < top.points && (
            <div className="recap-award">
              <small>🧯 Rough week</small>
              <strong>{name(last.teamId)}</strong>
              <span>{fmtPts1(last.points)} pts. There’s always next week.</span>
            </div>
          )
        )}
        {data.awards
          ?.filter((a) => a.key === 'benchwarmer' || a.key === 'boom' || a.key === 'bust' || a.key === 'dead' || a.key === 'lifesupport')
          .map((a) => (
            <div key={`${a.key}-${a.teamId}`} className="recap-award">
              <small>
                {a.emoji} {a.title}
              </small>
              <strong>{a.key === 'boom' || a.key === 'bust' ? player(a.playerId!) : name(a.teamId)}</strong>
              <span>{a.key === 'boom' || a.key === 'bust' ? `${a.detail.split(': ').slice(1).join(': ')} for ${name(a.teamId)}` : a.detail}</span>
            </div>
          ))}
      </div>
      )}
      <div className="recap-foot">Season leader: {data.teams.length ? name([...data.teams].sort((a, b) => a.rank - b.rank)[0]!.teamId) : '–'}</div>
    </div>
  );
}
