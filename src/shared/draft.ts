/** Snake draft ordering. */

export interface DraftSlot {
  pickNo: number; // 1-based overall pick
  round: number; // 1-based
  pickInRound: number; // 1-based
  teamId: number;
}

/** Full snake order: round 1 in draft order, round 2 reversed, and so on. */
export function snakeOrder(teamIdsInDraftOrder: readonly number[], rounds: number): DraftSlot[] {
  const n = teamIdsInDraftOrder.length;
  const out: DraftSlot[] = [];
  for (let r = 1; r <= rounds; r++) {
    const order = r % 2 === 1 ? teamIdsInDraftOrder : [...teamIdsInDraftOrder].reverse();
    order.forEach((teamId, i) => {
      out.push({ pickNo: (r - 1) * n + i + 1, round: r, pickInRound: i + 1, teamId });
    });
  }
  return out;
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
