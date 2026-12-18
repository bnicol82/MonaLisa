/** Trades between managers: how a league reviews them, and who gets a say. */

/**
 * - off: no trades.
 * - open: a trade goes through as soon as the other manager accepts.
 * - commissioner: once accepted, the commissioner approves or vetoes it.
 * - vote: once accepted, the rest of the league has a review period to veto it; a majority of
 *   the other managers vetoing kills it. (The commissioner can still step in either way.)
 */
export type TradeMode = 'off' | 'open' | 'commissioner' | 'vote';
export const TRADE_MODES: readonly TradeMode[] = ['off', 'open', 'commissioner', 'vote'];
export const DEFAULT_TRADE_MODE: TradeMode = 'commissioner';

export const TRADE_MODE_LABELS: Record<TradeMode, string> = {
  off: 'No trades',
  open: 'Trades go through when accepted',
  commissioner: 'Commissioner approves trades',
  vote: 'League votes (majority can veto)',
};

/** How long the league has to veto a trade in vote mode. */
export const TRADE_REVIEW_HOURS = 24;
/** The most players on each side of one trade. */
export const MAX_TRADE_PLAYERS = 5;
export const TRADE_NOTE_MAX = 200;

export function readTradeMode(raw: string | null | undefined): TradeMode {
  return TRADE_MODES.includes(raw as TradeMode) ? (raw as TradeMode) : DEFAULT_TRADE_MODE;
}

/** Vetoes needed to kill a trade: a majority of the managers who can vote. */
export function vetoesNeeded(voters: number): number {
  return voters <= 0 ? Infinity : Math.floor(voters / 2) + 1;
}

export type TradeStatus = 'proposed' | 'review' | 'done' | 'declined' | 'cancelled' | 'vetoed' | 'failed';
export const OPEN_TRADE_STATUSES: readonly TradeStatus[] = ['proposed', 'review'];
