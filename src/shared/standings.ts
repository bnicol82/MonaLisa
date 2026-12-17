/**
 * NFL standings and the playoff picture, worked out from game results.
 *
 * Seeding follows the NFL's format (per conference: four division winners seeded 1–4 by
 * record, then three wild cards) with the main tiebreakers: head-to-head, division record,
 * conference record, strength of victory, strength of schedule and point differential.
 * (The full NFL procedure also has "common games" and a few rarer steps; it almost never
 * changes the order.)
 *
 * Clinch marks are conservative: they only appear when no remaining results could change
 * them, judged on win percentage alone, so a mark can show up a little later than the
 * NFL announces it, never too early.
 */
import { CONFERENCES, NFL_TEAMS, type Conference } from './nfl.js';

export interface NflGame {
  id: string;
  /** Mona Lisa numbering: 1–18 regular season, 19–22 postseason. */
  week: number;
  date: string | null;
  home: string;
  away: string;
  status: 'complete' | 'in_game' | 'pre_game';
  homePts: number | null;
  awayPts: number | null;
}

export interface NflRecord {
  w: number;
  l: number;
  t: number;
}

export type NflClinch = '*' | 'z' | 'x' | 'e';
export type NflRowStatus = 'division' | 'wildcard' | 'hunt' | 'out';

export interface NflStandingRow {
  team: string;
  conference: Conference;
  division: string;
  /** Place in the conference playoff order, 1–16. */
  rank: number;
  /** Place within the division, 1–4. */
  divRank: number;
  /** 1–7 while in playoff position (or once seeded), else null. */
  seed: number | null;
  status: NflRowStatus;
  clinch: NflClinch | null;
  record: NflRecord;
  pct: number;
  div: NflRecord;
  conf: NflRecord;
  home: NflRecord;
  away: NflRecord;
  pf: number;
  pa: number;
  streak: string | null;
  /** Last five results, oldest first: "WWLTW". */
  last5: string;
  remaining: number;
  /** Postseason only: still playing, or the round they went out in. */
  alive: boolean | null;
  outIn: string | null;
}

export type NflPhase = 'regular' | 'post' | 'done';

export interface PlayoffMark {
  conference: Conference;
  seed: number;
  clinch: NflClinch | null;
  /** "NFC #1 seed · clinched division" */
  label: string;
}

export interface NflStandingsResult {
  phase: NflPhase;
  conferences: { name: Conference; rows: NflStandingRow[] }[];
  /** Teams whose players are "in the playoffs": in playoff position, or still alive. */
  marks: Record<string, PlayoffMark>;
}

const POST_ROUNDS: Record<number, string> = { 19: 'Wild Card', 20: 'Divisional', 21: 'Conference Championships', 22: 'Super Bowl' };

const rec = (): NflRecord => ({ w: 0, l: 0, t: 0 });
export const pctOf = (r: NflRecord): number => {
  const g = r.w + r.l + r.t;
  return g ? (r.w + r.t / 2) / g : 0;
};
export const fmtRecord = (r: NflRecord): string => (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`);

interface Played {
  opp: string;
  result: 'W' | 'L' | 'T';
  pf: number;
  pa: number;
  week: number;
}

interface Totals {
  team: string;
  conference: Conference;
  division: string;
  record: NflRecord;
  div: NflRecord;
  conf: NflRecord;
  home: NflRecord;
  away: NflRecord;
  pf: number;
  pa: number;
  played: Played[];
  remaining: number;
}

const add = (r: NflRecord, result: 'W' | 'L' | 'T') => {
  if (result === 'W') r.w++;
  else if (result === 'L') r.l++;
  else r.t++;
};

export const isFinal = (g: NflGame): g is NflGame & { homePts: number; awayPts: number } =>
  g.status === 'complete' && g.homePts != null && g.awayPts != null;

function tally(games: NflGame[]): Map<string, Totals> {
  const totals = new Map<string, Totals>();
  for (const info of Object.values(NFL_TEAMS)) {
    totals.set(info.abbr, {
      team: info.abbr,
      conference: info.conference,
      division: info.division,
      record: rec(),
      div: rec(),
      conf: rec(),
      home: rec(),
      away: rec(),
      pf: 0,
      pa: 0,
      played: [],
      remaining: 0,
    });
  }
  const regular = games.filter((g) => g.week <= 18).sort((a, b) => a.week - b.week || (a.date ?? '').localeCompare(b.date ?? ''));
  for (const g of regular) {
    const home = totals.get(g.home);
    const away = totals.get(g.away);
    if (!home || !away) continue;
    if (!isFinal(g)) {
      home.remaining++;
      away.remaining++;
      continue;
    }
    const sides: [Totals, Totals, number, number, boolean][] = [
      [home, away, g.homePts, g.awayPts, true],
      [away, home, g.awayPts, g.homePts, false],
    ];
    for (const [me, them, pf, pa, isHome] of sides) {
      const result = pf > pa ? 'W' : pf < pa ? 'L' : 'T';
      add(me.record, result);
      if (me.division === them.division) add(me.div, result);
      if (me.conference === them.conference) add(me.conf, result);
      add(isHome ? me.home : me.away, result);
      me.pf += pf;
      me.pa += pa;
      me.played.push({ opp: them.team, result, pf, pa, week: g.week });
    }
  }
  return totals;
}

// ---------------------------------------------------------------- tiebreakers

type Criterion = (team: string, group: string[]) => number;

function makeCriteria(totals: Map<string, Totals>) {
  const get = (team: string) => totals.get(team)!;
  /** Win % in games among the group (0.5 if they haven't met). */
  const headToHead: Criterion = (team, group) => {
    const r = rec();
    for (const p of get(team).played) if (p.opp !== team && group.includes(p.opp)) add(r, p.result);
    return r.w + r.l + r.t ? pctOf(r) : 0.5;
  };
  /** With three or more clubs, head-to-head only counts as a sweep (beat all, or lost to all). */
  const sweep: Criterion = (team, group) => {
    if (group.length === 2) return headToHead(team, group);
    const others = group.filter((g) => g !== team);
    const vs = (opp: string) => get(team).played.filter((p) => p.opp === opp);
    if (others.every((o) => vs(o).length > 0 && vs(o).every((p) => p.result === 'W'))) return 1;
    if (others.every((o) => vs(o).length > 0 && vs(o).every((p) => p.result === 'L'))) return 0;
    return 0.5;
  };
  const divPct: Criterion = (team) => pctOf(get(team).div);
  const confPct: Criterion = (team) => pctOf(get(team).conf);
  const combined = (opps: string[]) => {
    const r = rec();
    for (const o of opps) {
      const or = get(o).record;
      r.w += or.w;
      r.l += or.l;
      r.t += or.t;
    }
    return pctOf(r);
  };
  const sov: Criterion = (team) => combined(get(team).played.filter((p) => p.result === 'W').map((p) => p.opp));
  const sos: Criterion = (team) => combined(get(team).played.map((p) => p.opp));
  const netPoints: Criterion = (team) => get(team).pf - get(team).pa;
  return {
    division: [headToHead, divPct, confPct, sov, sos, netPoints],
    wildcard: [sweep, confPct, sov, sos, netPoints],
  };
}

/**
 * Order clubs with the same record: find the best by the first criterion that separates
 * them (starting over whenever the group shrinks), take it out, and repeat.
 */
function breakTie(group: string[], criteria: Criterion[]): string[] {
  const out: string[] = [];
  let rest = [...group];
  while (rest.length > 1) {
    let candidates = [...rest];
    let i = 0;
    while (candidates.length > 1 && i < criteria.length) {
      const scores = candidates.map((t) => criteria[i]!(t, candidates));
      const best = Math.max(...scores);
      const next = candidates.filter((_, k) => Math.abs(scores[k]! - best) < 1e-9);
      if (next.length < candidates.length) {
        candidates = next;
        i = 0; // a smaller group starts the steps over
      } else i++;
    }
    const top = [...candidates].sort()[0]!;
    out.push(top);
    rest = rest.filter((t) => t !== top);
  }
  return [...out, ...rest];
}

/** Sort by win %; clubs with the same % are ordered by `tie`. */
function orderByPct(teams: string[], totals: Map<string, Totals>, tie: (group: string[]) => string[]): string[] {
  const byPct = new Map<number, string[]>();
  for (const t of teams) {
    const key = Math.round(pctOf(totals.get(t)!.record) * 1e6);
    byPct.set(key, [...(byPct.get(key) ?? []), t]);
  }
  return [...byPct.entries()].sort((a, b) => b[0] - a[0]).flatMap(([, group]) => (group.length > 1 ? tie(group) : group));
}

// ---------------------------------------------------------------- clinching

function clinchMark(team: string, totals: Map<string, Totals>): NflClinch | null {
  const me = totals.get(team)!;
  const games = (t: Totals) => t.record.w + t.record.l + t.record.t + t.remaining;
  const minPct = (t: Totals) => (games(t) ? (t.record.w + t.record.t / 2) / games(t) : 0);
  const maxPct = (t: Totals) => (games(t) ? (t.record.w + t.remaining + t.record.t / 2) / games(t) : 0);
  const conf = [...totals.values()].filter((t) => t.conference === me.conference && t.team !== team);
  const divisions = [...new Set(conf.map((t) => t.division))];
  const mine = { min: minPct(me), max: maxPct(me) };

  if (conf.every((t) => maxPct(t) < mine.min)) return '*';
  const rivals = conf.filter((t) => t.division === me.division);
  if (rivals.every((t) => maxPct(t) < mine.min)) return 'z';

  // Worst case: every club that could finish level with or ahead of us does. Each division's
  // winner is one of those clubs; the rest compete with us for the three wild cards.
  const threats = divisions.reduce((n, d) => n + Math.max(0, conf.filter((t) => t.division === d && maxPct(t) >= mine.min).length - 1), 0);
  if (threats < 3) return 'x';

  // Out: can't win the division, and at least three non-winners are sure to finish ahead.
  const cantWinDivision = rivals.some((t) => minPct(t) > mine.max);
  const ahead = divisions.reduce((n, d) => n + Math.max(0, conf.filter((t) => t.division === d && minPct(t) > mine.max).length - 1), 0);
  if (cantWinDivision && ahead >= 3) return 'e';
  return null;
}

// ---------------------------------------------------------------- standings

export function computeStandings(games: NflGame[]): NflStandingsResult {
  const totals = tally(games);
  const criteria = makeCriteria(totals);
  const regular = games.filter((g) => g.week <= 18 && NFL_TEAMS[g.home] && NFL_TEAMS[g.away]);
  const post = games.filter((g) => g.week >= 19 && NFL_TEAMS[g.home] && NFL_TEAMS[g.away]);
  const regularDone = regular.length > 0 && regular.every(isFinal);
  const superBowl = post.find((g) => g.week === 22);
  const phase: NflPhase = !regularDone ? 'regular' : superBowl && isFinal(superBowl) ? 'done' : 'post';

  // Postseason losers.
  const outIn = new Map<string, string>();
  for (const g of post) {
    if (!isFinal(g) || g.homePts === g.awayPts) continue;
    outIn.set(g.homePts > g.awayPts ? g.away : g.home, POST_ROUNDS[g.week] ?? 'Playoffs');
  }

  const conferences = CONFERENCES.map((name) => {
    const teams = [...totals.values()].filter((t) => t.conference === name).map((t) => t.team);
    const divisions = [...new Set(teams.map((t) => totals.get(t)!.division))];
    const divOrder = new Map<string, string[]>();
    for (const d of divisions) {
      const members = teams.filter((t) => totals.get(t)!.division === d);
      divOrder.set(d, orderByPct(members, totals, (g) => breakTie(g, criteria.division)));
    }
    const winners = orderByPct(
      divisions.map((d) => divOrder.get(d)![0]!),
      totals,
      (g) => breakTie(g, criteria.wildcard),
    );
    // Wild-card ties: only the best club from each division is compared at a time.
    const others = teams.filter((t) => !winners.includes(t));
    const wildOrder = orderByPct(others, totals, (group) => {
      const out: string[] = [];
      let rest = [...group];
      while (rest.length) {
        const eligible = divisions
          .map((d) => divOrder.get(d)!.find((t) => rest.includes(t)))
          .filter((t): t is string => t != null);
        const top = breakTie(eligible, criteria.wildcard)[0]!;
        out.push(top);
        rest = rest.filter((t) => t !== top);
      }
      return out;
    });
    const order = [...winners, ...wildOrder];
    const rows: NflStandingRow[] = order.map((team, i) => {
      const t = totals.get(team)!;
      const clinch = clinchMark(team, totals);
      const seeded = i < 7;
      const streakOf = () => {
        const last = t.played[t.played.length - 1];
        if (!last) return null;
        let n = 0;
        for (let k = t.played.length - 1; k >= 0 && t.played[k]!.result === last.result; k--) n++;
        return `${last.result}${n}`;
      };
      return {
        team,
        conference: name,
        division: t.division,
        rank: i + 1,
        divRank: divOrder.get(t.division)!.indexOf(team) + 1,
        seed: seeded ? i + 1 : null,
        status: i < 4 ? 'division' : i < 7 ? 'wildcard' : clinch === 'e' || regularDone ? 'out' : 'hunt',
        clinch: regularDone ? (seeded ? (i === 0 ? '*' : i < 4 ? 'z' : 'x') : 'e') : clinch,
        record: t.record,
        pct: pctOf(t.record),
        div: t.div,
        conf: t.conf,
        home: t.home,
        away: t.away,
        pf: t.pf,
        pa: t.pa,
        streak: streakOf(),
        last5: t.played
          .slice(-5)
          .map((p) => p.result)
          .join(''),
        remaining: t.remaining,
        alive: phase === 'regular' ? null : seeded && !outIn.has(team),
        outIn: phase === 'regular' ? null : seeded ? (outIn.get(team) ?? null) : 'Regular season',
      };
    });
    return { name, rows };
  });

  const marks: Record<string, PlayoffMark> = {};
  // Before any game is final everyone is 0-0: nobody is "in playoff position" yet.
  if (!regular.some(isFinal)) return { phase, conferences, marks };
  for (const c of conferences) {
    for (const r of c.rows) {
      if (r.seed == null) continue;
      if (phase !== 'regular' && !r.alive) continue;
      const clinched =
        phase === 'regular'
          ? r.clinch === '*'
            ? ' · clinched #1 seed'
            : r.clinch === 'z'
              ? ' · clinched division'
              : r.clinch === 'x'
                ? ' · clinched playoffs'
                : ' · in playoff position'
          : phase === 'done'
            ? ' · champions'
            : ' · still alive';
      marks[r.team] = { conference: c.name, seed: r.seed, clinch: r.clinch, label: `${c.name} #${r.seed} seed${clinched}` };
    }
  }
  return { phase, conferences, marks };
}
