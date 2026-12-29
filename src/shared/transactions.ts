/** The league's moves (adds, drops and trades), as the Players page and the chat show them. */

export interface LeagueTransaction {
  id: number;
  teamId: number;
  /** add | drop | add_drop, with a waiver_ or commish_ prefix; or trade (one row per player, for the team that got him). */
  type: string;
  addPlayerId: string | null;
  dropPlayerId: string | null;
  createdAt: string;
}

export type MoveEntry =
  | { kind: 'move'; id: number; at: string; teamId: number; how: string; addPlayerId: string | null; dropPlayerId: string | null }
  | { kind: 'trade'; id: number; at: string; sides: { teamId: number; got: string[] }[] };

/** How a pickup or drop was made. */
export function moveHow(type: string): string {
  return type.startsWith('commish_') ? 'By the commissioner' : type.startsWith('waiver_') ? 'Waiver claim' : 'Free agent move';
}

/** Moves newest first, with the rows of one trade (saved together, at the same instant) as one entry. */
export function moveHistory(rows: readonly LeagueTransaction[]): MoveEntry[] {
  const out: MoveEntry[] = [];
  const trades = new Map<string, Extract<MoveEntry, { kind: 'trade' }>>();
  for (const r of rows) {
    if (r.type !== 'trade') {
      out.push({
        kind: 'move',
        id: r.id,
        at: r.createdAt,
        teamId: r.teamId,
        how: moveHow(r.type),
        addPlayerId: r.addPlayerId,
        dropPlayerId: r.dropPlayerId,
      });
      continue;
    }
    if (!r.addPlayerId) continue;
    let trade = trades.get(r.createdAt);
    if (!trade) {
      trade = { kind: 'trade', id: r.id, at: r.createdAt, sides: [] };
      trades.set(r.createdAt, trade);
      out.push(trade);
    }
    const side = trade.sides.find((s) => s.teamId === r.teamId);
    if (side) side.got.push(r.addPlayerId);
    else trade.sides.push({ teamId: r.teamId, got: [r.addPlayerId] });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
}

/**
 * Who each waiver pick dropped. A turn's result only names the player who was picked up, so the drop
 * comes from the move saved with it: the same team and player, right after the turn ended.
 * Returns null when nobody was dropped, and undefined when there's no matching move.
 */
export function droppedFor(
  result: { teamId: number; at: string; playerId?: string | null },
  rows: readonly LeagueTransaction[],
): string | null | undefined {
  if (!result.playerId) return undefined;
  const ended = Date.parse(result.at);
  let best: LeagueTransaction | undefined;
  let gap = 60_000;
  for (const r of rows) {
    if (r.type === 'trade' || r.teamId !== result.teamId || r.addPlayerId !== result.playerId) continue;
    const d = Math.abs(Date.parse(r.createdAt) - ended);
    if (d <= gap) {
      best = r;
      gap = d;
    }
  }
  return best ? best.dropPlayerId : undefined;
}
