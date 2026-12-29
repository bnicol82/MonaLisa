import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useApi } from '../hooks';
import { fmtDateTime } from '../format';
import { moveHistory, type MoveEntry } from '../../shared/transactions';
import type { LeagueDetail, PlayerInfo, TransactionsResponse } from '../../shared/types';
import { Card, ErrorNote, PlayerLabel, TeamAvatar } from './ui';

/** Moves shown before "Show all". */
const FIRST = 3;

/** One player in a move. `undefined` means there isn't one on that side. */
export interface TxSide {
  player: PlayerInfo | null | undefined;
  id: string | null;
}

/** The player lines of a move. The labels share a column, so the players line up under each other. */
export function TxLines({ add, drop, trade = false }: { add?: TxSide | null; drop?: TxSide | null; trade?: boolean }) {
  return (
    <div className="tx-lines">
      {add && (
        <>
          <span className={`tx ${trade ? 'tx-trade' : 'tx-add'}`}>{trade ? '⇄ TRADE' : '+ ADD'}</span>
          <PlayerLabel player={add.player} fallbackId={add.id} />
        </>
      )}
      {drop && (
        <>
          <span className="tx tx-drop">− DROP</span>
          <PlayerLabel player={drop.player} fallbackId={drop.id} />
        </>
      )}
    </div>
  );
}

/** Every add, drop and trade since the draft, newest first. */
export function TransactionsCard({ league, refreshKey }: { league: LeagueDetail; refreshKey: number }) {
  const res = useApi<TransactionsResponse>(`/leagues/${league.id}/transactions?all=1`, 30_000);
  const { reload } = res;
  // A move you just made shows up right away.
  useEffect(() => {
    if (refreshKey > 0) void reload();
  }, [refreshKey, reload]);
  const [all, setAll] = useState(false);
  const moves = useMemo(() => moveHistory(res.data?.transactions ?? []), [res.data]);
  if (!res.data) return res.error ? <ErrorNote error={res.error} /> : null;
  const players = res.data.players;
  const shown = all ? moves : moves.slice(0, FIRST);
  return (
    <Card className="tx-card">
      <div className="row between">
        <h3>🔄 Transactions</h3>
        <span className="tiny faint">{moves.length > 0 ? `${moves.length} ${moves.length === 1 ? 'move' : 'moves'}` : ''}</span>
      </div>
      {moves.length === 0 ? (
        <p className="small muted">No adds, drops or trades yet.</p>
      ) : (
        <ul className="tx-list">
          {shown.map((m) => (
            <li key={m.id} className="tx-item">
              {m.kind === 'move' ? <Move league={league} move={m} players={players} /> : <Trade league={league} trade={m} players={players} />}
            </li>
          ))}
        </ul>
      )}
      {moves.length > FIRST && (
        <button type="button" className="btn btn-small btn-ghost" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${moves.length} moves`}
        </button>
      )}
    </Card>
  );
}

const teamOf = (league: LeagueDetail, id: number) => league.teams.find((t) => t.id === id);

function Move({ league, move, players }: { league: LeagueDetail; move: Extract<MoveEntry, { kind: 'move' }>; players: Record<string, PlayerInfo> }) {
  const team = teamOf(league, move.teamId);
  const side = (id: string | null): TxSide | null => (id ? { player: players[id], id } : null);
  return (
    <>
      <div className="tx-head">
        {team && <TeamAvatar team={team} size={28} />}
        <span className="tx-who">
          <strong className="ellipsis">{team?.name ?? 'Former manager'}</strong>
          <span className="tiny faint ellipsis">
            {move.how} · {fmtDateTime(move.at)}
          </span>
        </span>
      </div>
      <TxLines add={side(move.addPlayerId)} drop={side(move.dropPlayerId)} />
    </>
  );
}

function Trade({ league, trade, players }: { league: LeagueDetail; trade: Extract<MoveEntry, { kind: 'trade' }>; players: Record<string, PlayerInfo> }) {
  return (
    <>
      <div className="tx-head">
        <span className="tx-swap" aria-hidden="true">
          <ArrowLeftRight size={15} />
        </span>
        <span className="tx-who">
          <strong>Trade</strong>
          <span className="tiny faint ellipsis">{fmtDateTime(trade.at)}</span>
        </span>
      </div>
      {trade.sides.map((s) => (
        <div key={s.teamId} className="tx-side">
          <span className="small muted ellipsis">{teamOf(league, s.teamId)?.name ?? 'Former manager'} got</span>
          {s.got.map((id) => (
            <PlayerLabel key={id} player={players[id]} fallbackId={id} />
          ))}
        </div>
      ))}
    </>
  );
}
