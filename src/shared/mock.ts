/**
 * Mock drafts: a practice draft against computer teams, run entirely in the browser.
 *
 * How the computer teams think. A player is worth his projected points per game in every
 * league week his NFL team plays. Nobody knows how the playoffs will go, so each computer
 * team plays the rest of the season out many times ("scenarios"): regular-season games are
 * on the schedule; a team makes the playoffs with its current odds, and then keeps winning
 * with a chance based on its record (a #1 seed sits out the Wild Card round). In each
 * scenario a roster scores its best legal lineup every week (QB/RB/WR/TE + three
 * RB/WR/TE/K/DEF), so bench players count when they fill in for a starter whose team is
 * idle or knocked out. A pick's worth is how much it adds to the roster across scenarios.
 *
 * Strategies differ in what they believe and how much risk they like: the Stacker is sure
 * one team goes deep, the Super Bowl Bettor has picked both finalists, the Hedger cares
 * about its worst cases, the Upside Chaser expects chaos and chases its best cases, and so
 * on. Everyone also looks ahead: if the next good player at a position will be gone by
 * their next turn, they take him now.
 */
import { snakeOrder } from './draft.js';
import { expectedGames, type TeamOutlook } from './outlook.js';
import { draftReport, type DraftReportCore } from './report.js';
import { rosterSize } from './rules.js';
import type { PlayerInfo } from './types.js';

export interface MockPlayer extends PlayerInfo {
  /** Projected points per game in this league's scoring. */
  perGame: number;
  /** Expected games left in the league's weeks. */
  games: number;
}

export interface MockPool {
  leagueName: string;
  season: number;
  /** The league weeks still to score. */
  weeks: number[];
  /** Best first (projected points for the rest of the season). */
  players: MockPlayer[];
  outlooks: TeamOutlook[];
  /** The real league's size and bench, as the default setup. */
  teamCount: number;
  benchSlots: number;
}

export type StrategyKey = 'analyst' | 'stacker' | 'bettor' | 'hedger' | 'chaser' | 'oldpro';

export interface Strategy {
  key: StrategyKey;
  label: string;
  emoji: string;
  blurb: string;
}

export const STRATEGIES: Record<StrategyKey, Strategy> = {
  analyst: {
    key: 'analyst',
    label: 'The Analyst',
    emoji: '🧠',
    blurb: 'Plays the odds: points per game times games left, and plans around who’ll be gone by the next turn.',
  },
  stacker: {
    key: 'stacker',
    label: 'The Stacker',
    emoji: '🧱',
    blurb: 'Picks one team to make a deep run and loads up on its players. Huge if they win, ugly if they don’t.',
  },
  bettor: {
    key: 'bettor',
    label: 'The Super Bowl Bettor',
    emoji: '🎰',
    blurb: 'Calls the Super Bowl on draft day, one AFC and one NFC team, and drafts toward both.',
  },
  hedger: {
    key: 'hedger',
    label: 'The Hedger',
    emoji: '🛡️',
    blurb: 'Spreads picks across teams and both conferences so one upset can’t sink the roster.',
  },
  chaser: {
    key: 'chaser',
    label: 'The Upside Chaser',
    emoji: '🚀',
    blurb: 'Expects chaos: treats playoff games as coin flips and chases the biggest weekly scorers.',
  },
  oldpro: {
    key: 'oldpro',
    label: 'The Old Pro',
    emoji: '🏈',
    blurb: 'Gets a quarterback early, fills the lineup with skill players and saves kickers and defenses for last.',
  },
};

/** The order computer teams are dealt out in (a full league repeats the Analyst). */
const LINEUP: StrategyKey[] = ['analyst', 'stacker', 'hedger', 'bettor', 'chaser', 'oldpro', 'analyst'];
const BOT_NAMES: Record<StrategyKey, string[]> = {
  analyst: ['Spreadsheet Sue', 'Captain Chalk'],
  stacker: ['Stack Attack'],
  bettor: ['Vegas Vic'],
  hedger: ['Hedge Fund Hank'],
  chaser: ['Chaos Carl'],
  oldpro: ['Old School Otis'],
};

export interface MockTeam {
  id: number;
  name: string;
  /** null = the person drafting. */
  strategy: StrategyKey | null;
  /** NFL teams this computer team believes in (Stacker: one; Bettor: one per conference). */
  targets: string[];
}

export interface MockPick {
  pickNo: number;
  teamId: number;
  playerId: string;
  /** Why the computer team made this pick (empty for the person's own picks). */
  reason: string;
  auto?: boolean;
}

export interface MockState {
  seed: number;
  /** In draft order. */
  teams: MockTeam[];
  userTeamId: number;
  benchSlots: number;
  picks: MockPick[];
}

export interface MockOptions {
  teamCount: number;
  /** 1-based draft slot for the person, or null for a random one. */
  slot: number | null;
  seed?: number;
}

// ------------------------------------------------------------------ randomness

/** A small seeded random number generator, so a mock can be replayed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

function weightedPick<T>(items: readonly T[], weight: (t: T) => number, rand: () => number): T | null {
  const total = items.reduce((s, t) => s + Math.max(0, weight(t)), 0);
  if (total <= 0) return items[0] ?? null;
  let r = rand() * total;
  for (const t of items) {
    r -= Math.max(0, weight(t));
    if (r <= 0) return t;
  }
  return items[items.length - 1] ?? null;
}

// ------------------------------------------------------------------ setup

/** Players who won't play: the computer teams skip them. */
const OUT = new Set(['IR', 'Out', 'PUP', 'Sus', 'NA', 'DNR']);
export const isOut = (p: MockPlayer) => OUT.has(p.injury ?? '');

/** A team's draw: how good its best players are and how long it should last. */
function teamAppeal(pool: MockPool, o: TeamOutlook): number {
  const top = pool.players
    .filter((p) => p.team === o.team && !isOut(p))
    .map((p) => p.perGame)
    .sort((a, b) => b - a)
    .slice(0, 3)
    .reduce((s, v) => s + v, 0);
  return top * expectedGames(o) ** 3 * o.playoffChance;
}

export function createMock(pool: MockPool, opts: MockOptions): MockState {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = seededRandom(seed);
  const n = Math.min(8, Math.max(2, Math.round(opts.teamCount)));
  const slot = opts.slot != null && opts.slot >= 1 && opts.slot <= n ? opts.slot : 1 + Math.floor(rand() * n);
  // Deal out strategies in a shuffled order, so a small mock gets a mix.
  const keys = [...LINEUP];
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [keys[i], keys[j]] = [keys[j]!, keys[i]!];
  }
  const used = new Map<StrategyKey, number>();
  // Only real contenders get believed in: teams likely to make the playoffs.
  const contenders = pool.outlooks.filter((o) => o.playoffChance >= 0.3 && o.playoffWeeks.length > 0);
  const teams: MockTeam[] = [];
  let k = 0;
  for (let i = 1; i <= n; i++) {
    if (i === slot) {
      teams.push({ id: i, name: 'You', strategy: null, targets: [] });
      continue;
    }
    const key = keys[k++ % keys.length]!;
    const count = used.get(key) ?? 0;
    used.set(key, count + 1);
    const names = BOT_NAMES[key];
    let targets: string[] = [];
    if (key === 'stacker') {
      const t = weightedPick(contenders, (o) => teamAppeal(pool, o), rand);
      targets = t ? [t.team] : [];
    } else if (key === 'bettor') {
      for (const conf of ['AFC', 'NFC']) {
        const t = weightedPick(
          contenders.filter((o) => o.conference === conf),
          (o) => teamAppeal(pool, o),
          rand,
        );
        if (t) targets.push(t.team);
      }
    }
    teams.push({ id: i, name: names[count % names.length]! + (count >= names.length ? ' II' : ''), strategy: key, targets });
  }
  const benchSlots = n === pool.teamCount ? pool.benchSlots : 2 + (8 - n);
  return { seed, teams, userTeamId: slot, benchSlots, picks: [] };
}

export function mockOrder(state: MockState) {
  return snakeOrder(
    state.teams.map((t) => t.id),
    rosterSize(state.benchSlots),
  );
}

/** The slot on the clock, or null when the mock is over. */
export function mockOnClock(state: MockState) {
  return mockOrder(state)[state.picks.length] ?? null;
}

// ------------------------------------------------------------------ scenarios

const SCENARIOS = 48;

interface Belief {
  playoffChance?: number;
  winChance?: number;
}

/**
 * Plays out the rest of the season `count` times. For each NFL team, a bitmask per scenario of
 * the league weeks (by index in `weeks`) it plays in.
 */
export function sampleScenarios(
  outlooks: readonly TeamOutlook[],
  weeks: readonly number[],
  count: number,
  rand: () => number,
  belief: (o: TeamOutlook) => Belief = () => ({}),
): Map<string, Int32Array> {
  const index = new Map(weeks.map((w, i) => [w, i]));
  const out = new Map<string, Int32Array>();
  for (const o of outlooks) {
    const b = belief(o);
    const make = b.playoffChance ?? o.playoffChance;
    const win = b.winChance ?? o.winChance;
    let regular = 0;
    for (const w of o.regularWeeks) {
      const i = index.get(w);
      if (i != null) regular |= 1 << i;
    }
    const masks = new Int32Array(count);
    for (let s = 0; s < count; s++) {
      let mask = regular;
      if (o.playoffWeeks.length && rand() < make) {
        for (let r = 0; r < o.playoffWeeks.length; r++) {
          const i = index.get(o.playoffWeeks[r]!);
          if (i != null) mask |= 1 << i;
          if (rand() >= win) break; // lost this one: out after it
        }
      }
      masks[s] = mask;
    }
    out.set(o.team, masks);
  }
  return out;
}

const SUPER = new Set(['QB', 'RB', 'WR', 'TE']);
const FLEX = new Set(['RB', 'WR', 'TE', 'K', 'DEF']);

interface Slotted {
  v: number;
  sup: boolean;
  flex: boolean;
}

/** Best lineup score: one QB/RB/WR/TE slot, then three RB/WR/TE/K/DEF slots. */
function bestLineup(players: Slotted[]): number {
  const flex = players.filter((p) => p.flex).sort((a, b) => b.v - a.v);
  const top3 = (skip: Slotted | null) => {
    let sum = 0;
    let taken = 0;
    for (const p of flex) {
      if (p === skip) continue;
      sum += p.v;
      if (++taken === 3) break;
    }
    return sum;
  };
  let best = top3(null);
  for (const p of players) if (p.sup) best = Math.max(best, p.v + top3(p.flex ? p : null));
  return best;
}

/** A roster's total points in each scenario. */
export function rosterTotals(roster: readonly Pick<MockPlayer, 'team' | 'positions' | 'perGame' | 'injury'>[], masks: Map<string, Int32Array>, weekCount: number, scenarios: number): Float64Array {
  const totals = new Float64Array(scenarios);
  const slotted = roster.map((p) => ({
    p,
    s: {
      v: playerValue(p),
      sup: p.positions.some((x) => SUPER.has(x)),
      flex: p.positions.some((x) => FLEX.has(x)),
    },
    m: p.team ? masks.get(p.team) : undefined,
  }));
  for (let s = 0; s < scenarios; s++) {
    let total = 0;
    for (let w = 0; w < weekCount; w++) {
      const bit = 1 << w;
      const playing: Slotted[] = [];
      for (const x of slotted) if (x.m && x.m[s]! & bit) playing.push(x.s);
      if (playing.length) total += bestLineup(playing);
    }
    totals[s] = total;
  }
  return totals;
}

/** Points per game, marked down for a player who's questionable. */
function playerValue(p: Pick<MockPlayer, 'perGame' | 'injury'>): number {
  if (OUT.has(p.injury ?? '')) return 0;
  return p.injury === 'Questionable' ? p.perGame * 0.85 : p.injury === 'Doubtful' ? p.perGame * 0.3 : p.perGame;
}

type Risk = 'mean' | 'floor' | 'ceiling';
function objective(totals: Float64Array, risk: Risk): number {
  const n = totals.length;
  let mean = 0;
  for (const t of totals) mean += t;
  mean /= n;
  if (risk === 'mean') return mean;
  let v = 0;
  for (const t of totals) v += (t - mean) ** 2;
  const sd = Math.sqrt(v / n);
  return risk === 'floor' ? mean - 0.6 * sd : mean + 0.6 * sd;
}

interface Mind {
  risk: Risk;
  noise: number;
  lookahead: number;
  belief: (o: TeamOutlook) => Belief;
}

function mindOf(team: MockTeam | null, strategy: StrategyKey): Mind {
  const targets = new Set(team?.targets ?? []);
  const believer = (o: TeamOutlook): Belief => (targets.has(o.team) ? { playoffChance: 0.98, winChance: 0.82 } : {});
  switch (strategy) {
    case 'stacker':
      return { risk: 'ceiling', noise: 0.05, lookahead: 0.4, belief: believer };
    case 'bettor':
      return { risk: 'mean', noise: 0.05, lookahead: 0.5, belief: believer };
    case 'hedger':
      return { risk: 'floor', noise: 0.04, lookahead: 0.5, belief: () => ({}) };
    case 'chaser':
      return { risk: 'ceiling', noise: 0.07, lookahead: 0.3, belief: (o) => ({ winChance: 0.5, playoffChance: o.playoffChance > 0.15 ? Math.min(1, o.playoffChance + 0.15) : o.playoffChance }) };
    case 'oldpro':
      return { risk: 'mean', noise: 0.05, lookahead: 0.3, belief: () => ({}) };
    default:
      return { risk: 'mean', noise: 0.025, lookahead: 0.6, belief: () => ({}) };
  }
}

// ------------------------------------------------------------------ picking

export interface MockChoice {
  playerId: string;
  reason: string;
}

/** Most of a kind a team wants: a backup QB can help, a second kicker never does. */
const CAPS: Record<string, number> = { QB: 2, TE: 2, K: 1, DEF: 1 };

/** Projected points for the rest of the season, on its own. */
export const soloValue = (p: MockPlayer) => playerValue(p) * p.games;

/**
 * The pick for the team on the clock, thinking the way its strategy does. `as` overrides the
 * strategy (the person's suggestion and autopick use the Analyst).
 */
export function chooseMockPick(pool: MockPool, state: MockState, as?: StrategyKey): MockChoice | null {
  const slot = mockOnClock(state);
  if (!slot) return null;
  const team = state.teams.find((t) => t.id === slot.teamId) ?? null;
  const strategy = as ?? team?.strategy ?? 'analyst';
  const mind = mindOf(as ? null : team, strategy);
  const rand = seededRandom(state.seed * 31 + slot.pickNo * 7919);
  const byId = new Map(pool.players.map((p) => [p.id, p]));
  const taken = new Set(state.picks.map((p) => p.playerId));
  const roster = state.picks.filter((p) => p.teamId === slot.teamId).map((p) => byId.get(p.playerId)!).filter(Boolean);
  const order = mockOrder(state);
  const counts = new Map<string, number>();
  for (const r of roster) counts.set(r.position, (counts.get(r.position) ?? 0) + 1);

  const rounds = rosterSize(state.benchSlots);
  const left = rounds - roster.length; // picks this team has left, this one included
  const available = pool.players.filter((p) => !taken.has(p.id) && p.team && !isOut(p));
  const allowed = available.filter((p) => (counts.get(p.position) ?? 0) < (CAPS[p.position] ?? 99));
  const usable = allowed.length ? allowed : available;
  if (!usable.length) {
    const any = pool.players.find((p) => !taken.has(p.id));
    return any ? { playerId: any.id, reason: 'Last one standing' } : null;
  }

  // The Old Pro holds kickers and defenses until the last two rounds.
  const oldProWaits = strategy === 'oldpro' && left > 2;
  const list = oldProWaits ? usable.filter((p) => p.position !== 'K' && p.position !== 'DEF') : usable;
  const ranked = [...(list.length ? list : usable)].sort((a, b) => soloValue(b) - soloValue(a));
  // A shortlist: the best 30 overall plus the best few at each position.
  const short = new Set(ranked.slice(0, 30));
  const perPos = new Map<string, number>();
  for (const p of ranked) {
    const c = perPos.get(p.position) ?? 0;
    if (c < 4) short.add(p);
    perPos.set(p.position, c + 1);
  }

  const masks = sampleScenarios(pool.outlooks, pool.weeks, SCENARIOS, seededRandom(state.seed + slot.teamId * 1009), mind.belief);
  const weekCount = pool.weeks.length;
  const base = objective(rosterTotals(roster, masks, weekCount, SCENARIOS), mind.risk);
  const marginal = (p: MockPlayer) => objective(rosterTotals([...roster, p], masks, weekCount, SCENARIOS), mind.risk) - base;

  // Look ahead: who'll be gone before this team picks again (others take the best on the board).
  const next = order.findIndex((s, i) => i > slot.pickNo - 1 && s.teamId === slot.teamId);
  const between = next < 0 ? -1 : next - (slot.pickNo - 1) - 1;
  const fallback = new Map<string, number>();
  if (between >= 0 && left > 1) {
    const gone = new Set(
      [...available]
        .sort((a, b) => soloValue(b) - soloValue(a))
        .slice(0, between)
        .map((p) => p.id),
    );
    for (const p of ranked) {
      if (gone.has(p.id) || fallback.has(p.position)) continue;
      fallback.set(p.position, marginal(p));
    }
  }

  const rosterTeams = new Set(roster.map((p) => p.team));
  const conferences = new Map(pool.outlooks.map((o) => [o.team, o.conference]));
  const hasQb = roster.some((p) => p.position === 'QB');
  let best: { p: MockPlayer; score: number; gain: number; scarcity: number } | null = null;
  for (const p of short) {
    const gain = marginal(p);
    const scarcity = fallback.has(p.position) ? Math.max(0, gain - fallback.get(p.position)!) : 0;
    let score = gain + mind.lookahead * scarcity;
    if (strategy === 'oldpro' && p.position === 'QB' && !hasQb) score *= 1.25;
    if (strategy === 'hedger' && p.team && rosterTeams.has(p.team)) score *= 0.85;
    score *= 1 + mind.noise * gaussian(rand);
    if (!best || score > best.score) best = { p, score, gain, scarcity };
  }
  const pick = best!;

  // Why, in a few words.
  const p = pick.p;
  const team3 = p.team ?? '';
  const sameTeam = roster.filter((r) => r.team === p.team).length;
  const consensus = ranked.indexOf(p); // 0 = best left on the board
  let reason: string;
  if (team && !as && team.targets.includes(team3)) {
    if (strategy === 'bettor') reason = `${team3} is in my Super Bowl`;
    else reason = sameTeam ? `Stacking ${team3} (${ordinal(sameTeam + 1)} one)` : `All in on ${team3}`;
  } else if (p.position === 'QB' && !hasQb && roster.length < 3) {
    reason = 'Locks in a quarterback';
  } else if (pick.scarcity > pick.gain * 0.3 && pick.scarcity > 2) {
    reason = `Last top ${p.position} before the run`;
  } else if (strategy === 'hedger' && p.team && !rosterTeams.has(p.team)) {
    const confs = new Set(roster.map((r) => conferences.get(r.team ?? '')));
    reason = confs.size === 1 && !confs.has(conferences.get(p.team)) ? `Covers the ${conferences.get(p.team)}` : `Spreads the risk: first ${p.team} player`;
  } else if (strategy === 'chaser' && (pool.outlooks.find((o) => o.team === p.team)?.seed ?? 8) >= 4) {
    reason = `Betting on a ${team3} upset run`;
  } else if ((p.position === 'K' || p.position === 'DEF') && left <= 2) {
    reason = `Saves the ${p.position} for last`;
  } else if ((pool.outlooks.find((o) => o.team === p.team)?.playoffChance ?? 1) === 0) {
    reason = 'Fills in for the rest of the regular season';
  } else if (consensus >= 8) {
    reason = 'Better fit than the names above him';
  } else if (roster.length && pick.gain < soloValue(p) * 0.5) {
    reason = 'Depth for when a starter’s team is out';
  } else {
    reason = 'Best value on the board';
  }
  return { playerId: p.id, reason };
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}

/** Make a pick (returns a new state). */
export function applyMockPick(state: MockState, playerId: string, reason = '', auto = false): MockState {
  const slot = mockOnClock(state);
  if (!slot || state.picks.some((p) => p.playerId === playerId)) return state;
  return { ...state, picks: [...state.picks, { pickNo: slot.pickNo, teamId: slot.teamId, playerId, reason, ...(auto ? { auto } : {}) }] };
}

/** The report card for a finished (or partly finished) mock. */
export function mockReport(pool: MockPool, state: MockState): DraftReportCore {
  const byId = new Map(pool.players.map((p) => [p.id, p]));
  return draftReport(
    state.picks.map((pk) => {
      const p = byId.get(pk.playerId);
      return { pickNo: pk.pickNo, teamId: pk.teamId, playerId: pk.playerId, positions: p?.positions ?? [], rank: p?.rank ?? null, value: p ? soloValue(p) : 0 };
    }),
    state.teams.map((t) => t.id),
  );
}

/** Each team's expected total across many simulated playoffs (neutral odds), and its range. */
export function mockOutlook(pool: MockPool, state: MockState): Map<number, { mean: number; low: number; high: number }> {
  const byId = new Map(pool.players.map((p) => [p.id, p]));
  const count = 200;
  const masks = sampleScenarios(pool.outlooks, pool.weeks, count, seededRandom(state.seed ^ 0x5eed));
  const out = new Map<number, { mean: number; low: number; high: number }>();
  for (const t of state.teams) {
    const roster = state.picks.filter((p) => p.teamId === t.id).map((p) => byId.get(p.playerId)!).filter(Boolean);
    const totals = [...rosterTotals(roster, masks, pool.weeks.length, count)].sort((a, b) => a - b);
    const mean = totals.reduce((s, v) => s + v, 0) / count;
    out.set(t.id, { mean, low: totals[Math.floor(count * 0.1)]!, high: totals[Math.floor(count * 0.9)]! });
  }
  return out;
}
