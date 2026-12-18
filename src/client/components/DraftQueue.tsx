/**
 * The draft queue: the players a manager wants, best first. Star players from the player list;
 * reorder them here. If the pick clock runs out, the autopick takes the top one still available.
 */
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Star, X } from 'lucide-react';
import { api } from '../api';
import type { DraftQueue, PlayerInfo } from '../../shared/types';
import { PlayerRow } from './PlayerRow';
import { Empty } from './ui';

export interface QueueControls {
  ids: string[];
  players: Record<string, PlayerInfo>;
  has: (id: string) => boolean;
  toggle: (p: PlayerInfo) => void;
  move: (index: number, by: -1 | 1) => void;
  remove: (id: string) => void;
  error: string | null;
}

/** Load and edit my draft queue; `refreshKey` reloads it (after picks, taken players drop off). */
export function useDraftQueue(leagueId: string, enabled: boolean, refreshKey: unknown): QueueControls {
  const [queue, setQueue] = useState<DraftQueue>({ playerIds: [], players: {} });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api<DraftQueue>(`/leagues/${leagueId}/draft/queue`)
      .then((q) => live && setQueue(q))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [leagueId, enabled, refreshKey]);

  const save = useCallback(
    (next: DraftQueue) => {
      setQueue(next); // show it right away
      api<DraftQueue>(`/leagues/${leagueId}/draft/queue`, { method: 'PUT', body: { playerIds: next.playerIds } })
        .then((q) => {
          setQueue(q);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    },
    [leagueId],
  );

  return {
    ids: queue.playerIds,
    players: queue.players,
    error,
    has: (id) => queue.playerIds.includes(id),
    toggle: (p) =>
      save(
        queue.playerIds.includes(p.id)
          ? { ...queue, playerIds: queue.playerIds.filter((x) => x !== p.id) }
          : { playerIds: [...queue.playerIds, p.id], players: { ...queue.players, [p.id]: p } },
      ),
    move: (i, by) => {
      const ids = [...queue.playerIds];
      const j = i + by;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
      save({ ...queue, playerIds: ids });
    },
    remove: (id) => save({ ...queue, playerIds: queue.playerIds.filter((x) => x !== id) }),
  };
}

/** The star button that adds a player to (or takes him off) my queue. */
export function QueueStar({ queue, player }: { queue: QueueControls; player: PlayerInfo }) {
  const on = queue.has(player.id);
  return (
    <button
      type="button"
      className={`icon-btn sm queue-star ${on ? 'on' : ''}`}
      aria-label={on ? `Take ${player.name} off your queue` : `Add ${player.name} to your queue`}
      aria-pressed={on}
      onClick={() => queue.toggle(player)}
    >
      <Star size={16} fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}

/** My queue, in order, with buttons to reorder, remove, or draft (when it's my pick). */
export function QueueList({
  queue,
  onPlayer,
  draftButton,
}: {
  queue: QueueControls;
  onPlayer: (p: PlayerInfo) => void;
  draftButton?: (p: PlayerInfo) => React.ReactNode;
}) {
  if (queue.ids.length === 0) {
    return (
      <Empty emoji="⭐" title="Your queue is empty">
        Tap the star next to any player to line him up. If your pick clock runs out, you get the top player still on your list.
      </Empty>
    );
  }
  return (
    <ol className="queue-list">
      {queue.ids.map((id, i) => {
        const p = queue.players[id];
        if (!p) return null;
        return (
          <li key={id}>
            <span className="rank">{i + 1}</span>
            <PlayerRow
              player={p}
              onClick={() => onPlayer(p)}
              trailing={
                <span className="row queue-tools">
                  {draftButton?.(p)}
                  <button type="button" className="icon-btn sm" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => queue.move(i, -1)}>
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label={`Move ${p.name} down`}
                    disabled={i === queue.ids.length - 1}
                    onClick={() => queue.move(i, 1)}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button type="button" className="icon-btn sm" aria-label={`Take ${p.name} off your queue`} onClick={() => queue.remove(id)}>
                    <X size={15} />
                  </button>
                </span>
              }
            />
          </li>
        );
      })}
    </ol>
  );
}
