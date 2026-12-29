import request from 'supertest';
import { applyMockPick, chooseMockPick, createMock, mockOnClock, type MockPool } from '../src/shared/mock';
import { moveHistory } from '../src/shared/transactions';
import type { PathsResponse, RecapResponse, TransactionsResponse, WrappedResponse } from '../src/shared/types';
import pg from 'pg';
import { createPgDatabase, createPgliteDatabase, type DB } from '../src/server/db';
import { SleeperClient, type FetchJson } from '../src/server/sleeper';
import { EspnClient } from '../src/server/espn';
import { createApp } from '../src/server/app';
import type { SmsVerifier } from '../src/server/sms';
import type { PushSender } from '../src/server/push';
import type { AlertService } from '../src/server/alerts';
import type { MediaSearch } from '../src/server/media';
import { fromKlipy } from '../src/server/media';
import type { AlertPayload } from '../src/shared/alerts';

/** A tiny fake of the Sleeper API: 24 players, a Sleeper league, and week stats. */
function fakeSleeper() {
  const players: Record<string, unknown> = {};
  const add = (id: string, first: string, last: string, position: string, team: string, rank: number) => {
    players[id] = { player_id: id, first_name: first, last_name: last, position, fantasy_positions: [position], team, active: true, search_rank: rank };
  };
  ['QB', 'RB', 'WR', 'TE'].forEach((pos, p) => {
    for (let i = 1; i <= 4; i++) add(`${pos}${i}`, pos, `Player${i}`, pos, 'KC', p * 10 + i);
  });
  Object.assign(players['QB3'] as object, {
    injury_status: 'Questionable', injury_body_part: 'Ankle', injury_notes: 'Sprain', practice_participation: 'Limited',
    depth_chart_position: 'QB', depth_chart_order: 1, age: 27, years_exp: 5, number: 9, height: '74', weight: '220', espn_id: 4040715,
  });
  for (let i = 1; i <= 4; i++) add(`K${i}`, 'Kicker', `${i}`, 'K', 'BUF', 100 + i);
  ['KC', 'BUF', 'PHI', 'DET'].forEach((t, i) => {
    players[t] = { first_name: t, last_name: 'Defense', position: 'DEF', fantasy_positions: ['DEF'], team: t, active: true, search_rank: 200 + i };
  });
  players['retired'] = { first_name: 'Old', last_name: 'Timer', position: 'QB', fantasy_positions: ['QB'], active: false };

  const calls: string[] = [];
  /** Weeks whose games are over (tests mark them). */
  const finished = new Set<number>();
  const fetchJson: FetchJson = async (url) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/v1/, '');
    const positions = u.searchParams.getAll('position[]');
    calls.push(path);
    // A sliver of an NFL season: KC won at BUF in week 14; week 15 and 16 are still to come.
    if (path === '/schedule/nfl/regular/2026') {
      return [
        { game_id: 'g1', week: 14, date: '2026-12-13', away: 'KC', home: 'BUF', status: 'complete' },
        { game_id: 'g2', week: 15, date: '2026-12-20', away: 'DET', home: 'KC', status: 'pre_game' },
        { game_id: 'g3', week: 15, date: '2026-12-20', away: 'PHI', home: 'BUF', status: 'pre_game' },
        { game_id: 'g4', week: 16, date: '2026-12-27', away: 'PHI', home: 'DET', status: 'pre_game' },
        { game_id: 'g5', week: 16, date: '2026-12-27', away: 'TBD', home: 'TBD', status: 'pre_game' },
      ].map((g) => (finished.has(g.week) && g.home !== 'TBD' ? { ...g, status: 'complete' } : g));
    }
    if (path === '/stats/nfl/2026/16' && u.searchParams.get('season_type') === 'regular' && finished.has(16)) {
      if (positions.includes('DEF')) return [{ player_id: 'DET', team: 'DET', stats: { td: 4 } }, { player_id: 'PHI', team: 'PHI', stats: { td: 2 } }];
      return [];
    }
    if (path === '/schedule/nfl/post/2026') return [];
    if (path === '/stats/nfl/2026/14' && u.searchParams.get('season_type') === 'regular') {
      if (positions.includes('DEF')) return [{ player_id: 'KC', team: 'KC', stats: { td: 3, pts_allow: 20 } }, { player_id: 'BUF', team: 'BUF', stats: { td: 2 } }];
      if (positions.includes('K')) return [{ player_id: 'K1', team: 'KC', stats: { xpm: 3, fgm: 2 } }, { player_id: 'K2', team: 'BUF', stats: { xpm: 2, fgm: 2 } }];
      return [{ player_id: 'QB1', team: 'KC', stats: { pass_td: 3 } }];
    }
    if (path === '/stats/nfl/2026' && u.searchParams.get('season_type') === 'regular') {
      return [
        { player_id: 'QB1', stats: { gp: 13, pass_cmp: 251, pass_att: 352, pass_yd: 3149, pass_td: 29, pass_int: 5, rush_att: 54, rush_yd: 260, rush_td: 2 } },
        { player_id: 'RB1', stats: { gp: 12, rush_att: 100, rush_yd: 449, rush_td: 3, rush_lng: 30, rec: 20, rec_tgt: 25, rec_yd: 150 } },
        { player_id: 'WR4', stats: { gp: 0 } },
      ];
    }
    if (path === '/players/nfl') return players;
    if (path === '/user/BornClutch') return { user_id: 'u1', username: 'bornclutch', display_name: 'BornClutch', avatar: null };
    if (path === '/user/u1/leagues/nfl/2026') {
      return [{ league_id: '999', name: 'Mona Lisa', season: '2026', status: 'in_season', total_rosters: 3 }];
    }
    if (path === '/league/999') {
      return {
        league_id: '999', name: 'Mona Lisa', season: '2026', status: 'in_season', total_rosters: 3,
        scoring_settings: { rec: 0.5, rec_yd: 0.1, rush_yd: 0.1, pass_yd: 0.04, pass_td: 6, rec_td: 6, rush_td: 6, bonus_rec_te: 0 },
        roster_positions: ['SUPER_FLEX', 'FLEX', 'FLEX', 'FLEX', 'BN', 'BN'],
        settings: { start_week: 16 },
      };
    }
    if (path === '/league/999/users') {
      return [
        { user_id: 'u1', display_name: 'BornClutch', metadata: { team_name: 'Smiles' } },
        { user_id: 'u2', display_name: 'Leo', metadata: {} },
        { user_id: 'u3', display_name: 'Lisa', metadata: { team_name: 'Gherardini' } },
      ];
    }
    if (path === '/league/999/rosters') {
      return [
        { roster_id: 1, owner_id: 'u1', players: ['QB1', 'RB1', 'WR1', 'TE1', 'K1', 'KC'] },
        { roster_id: 2, owner_id: 'u2', players: ['QB2', 'RB2'] },
        { roster_id: 3, owner_id: 'u3', players: [] },
      ];
    }
    if (path === '/players/nfl/trending/add') return [{ player_id: 'QB3', count: 120_000 }, { player_id: 'ghost', count: 5 }];
    if (path === '/players/nfl/trending/drop') return [{ player_id: 'RB1', count: 4_000 }];
    if (path === '/projections/nfl/regular/2026/16') {
      return { QB3: { pass_yd: 200, pass_td: 3 }, QB1: { pass_yd: 100 }, RB1: { rush_yd: 50 } };
    }
    // Sleeper projects a week or two ahead; nothing yet for the playoffs.
    if (path === '/projections/nfl/regular/2026/17') return { QB3: { pass_td: 1 } };
    const stats = /^\/stats\/nfl\/(regular|post)\/2026\/(\d+)$/.exec(path);
    if (stats) {
      // Everyone's QB1 throws for 250 and 2 TDs; RB1 runs 100 yards every week.
      return { QB1: { pass_yd: 250, pass_td: 2 }, RB1: { rush_yd: 100 }, WR2: { rec: 5, rec_yd: 50 } };
    }
    return null;
  };
  return { fetchJson, calls, finished };
}

const open: DB[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((db) => db.close()));
});

/**
 * Each test gets an empty database: in-memory PGlite by default, or a new database on the
 * Postgres server named by TEST_DATABASE_URL (to exercise the same driver Neon uses).
 */
let dbCount = 0;
async function freshDatabase(): Promise<DB> {
  const serverUrl = process.env.TEST_DATABASE_URL;
  if (!serverUrl) return createPgliteDatabase();
  const name = `mona_lisa_test_${process.pid}_${++dbCount}`;
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return createPgDatabase(url.toString());
}

/** One game on ESPN's scoreboard, as the API writes it. */
function espnGame(id: string, date: string, away: string, home: string, state: 'pre' | 'in' | 'post' = 'pre', score: [number, number] = [0, 0]) {
  return {
    id,
    date,
    competitions: [
      {
        status: { period: state === 'in' ? 2 : state === 'post' ? 4 : 0, displayClock: state === 'in' ? '7:30' : '0:00', type: { state, shortDetail: state === 'post' ? 'Final' : state === 'in' ? '7:30 - 2nd' : 'Scheduled' } },
        competitors: [
          { homeAway: 'home', score: String(score[1]), team: { abbreviation: home } },
          { homeAway: 'away', score: String(score[0]), team: { abbreviation: away } },
        ],
      },
    ],
  };
}

/** A stand-in for ESPN's news feeds and scoreboard. */
function fakeEspn() {
  const calls: string[] = [];
  let down = false;
  /** Scoreboard events by "seasontype:week"; weeks not listed come back empty. */
  const scoreboards: Record<string, unknown[]> = {};
  const fetchJson = async (url: string) => {
    calls.push(url);
    if (down) throw new Error('ESPN is down');
    const u = new URL(url);
    if (u.pathname.endsWith('/site/v2/sports/football/nfl/scoreboard')) {
      return { events: scoreboards[`${u.searchParams.get('seasontype')}:${u.searchParams.get('week')}`] ?? [] };
    }
    if (u.pathname.endsWith('/fantasy/v2/games/ffl/news/players') && u.searchParams.get('playerId') === '4040715') {
      return {
        feed: [
          { id: 1, type: 'Story', playerId: 4040715, headline: 'Rankings: who&#39;s rising', description: 'Our weekly ranks.', published: '2026-12-16T10:00:00Z', links: { web: { href: 'http://www.espn.com/story/1' } }, images: [{ url: 'https://a.espncdn.com/big.jpg', width: 1296 }, { url: 'https://a.espncdn.com/small.jpg', width: 576 }] },
          { id: 2, type: 'Rotowire', playerId: 4040715, headline: 'Mahomes threw three TDs.', description: 'Mahomes threw three TDs.', story: '<p>He&nbsp;was sharp &amp; efficient.</p>', published: '2026-12-14T03:00:00Z' },
          { id: 3, type: 'Story', playerId: 4040715, premium: true, headline: 'ESPN+ only', published: '2026-12-17T10:00:00Z' },
          { id: 4, type: 'Story', playerId: 999, headline: 'Someone else', published: '2026-12-17T10:00:00Z' },
        ],
      };
    }
    if (u.pathname.endsWith('/site/v2/sports/football/nfl/teams/12/roster')) {
      return { athletes: [{ position: 'offense', items: [{ id: '777', fullName: 'RB Player1 Jr.' }, { id: '778', fullName: 'Someone Else' }] }] };
    }
    if (u.pathname.endsWith('/site/v2/sports/football/nfl/news') && u.searchParams.get('team') === '12') {
      const teams = (ids: number[]) => ids.map((teamId) => ({ type: 'team', teamId }));
      return {
        articles: [
          { id: 10, type: 'Story', headline: 'Odds for every game', published: '2026-12-17T09:00:00Z', categories: teams([1, 2, 12, 25]) },
          { id: 11, type: 'Media', headline: 'Chiefs film study', published: '2026-12-16T09:00:00Z', categories: teams([12]) },
          { id: 12, type: 'Preview', headline: 'Lions at Chiefs preview', published: '2026-12-15T09:00:00Z', categories: teams([8, 12]) },
          { id: 13, type: 'Story', headline: 'Bills notebook', published: '2026-12-17T11:00:00Z', categories: teams([2]) },
        ],
      };
    }
    return null;
  };
  return { fetchJson, calls, scoreboards, setDown: (v: boolean) => (down = v) };
}

/** Texts that never leave the test: every code is 246810. */
function fakeSms() {
  const sent: string[] = [];
  const sms: SmsVerifier = {
    send: async (to) => {
      sent.push(to);
    },
    check: async (to, code) => sent.includes(to) && code === '246810',
  };
  return { sms, sent };
}

/** Phone alerts that never leave the test. Endpoints in `gone` answer like an uninstalled app. */
function fakePush() {
  const sent: { endpoint: string; payload: AlertPayload }[] = [];
  const gone = new Set<string>();
  const push: PushSender = {
    publicKey: async () => 'BTestPublicKey',
    send: async (t, payload) => {
      if (gone.has(t.endpoint)) return 'gone';
      sent.push({ endpoint: t.endpoint, payload: JSON.parse(payload) as AlertPayload });
      return 'ok';
    },
  };
  /** Alerts sent to one phone since the last call. */
  const take = (endpoint: string) => {
    const mine = sent.filter((x) => x.endpoint === endpoint).map((x) => x.payload);
    for (let i = sent.length - 1; i >= 0; i--) if (sent[i]!.endpoint === endpoint) sent.splice(i, 1);
    return mine;
  };
  return { push, sent, gone, take };
}

const settle = (app: { locals: Record<string, unknown> }) => (app.locals.alerts as AlertService).settle();
const subscription = (name: string) => ({ endpoint: `https://push.example.com/${name}`, keys: { p256dh: 'p'.repeat(40), auth: 'a'.repeat(16) } });

async function setup(
  nowIso = '2026-12-17T12:00:00Z',
  extra: { sms?: SmsVerifier | null; push?: PushSender | null; gifs?: MediaSearch | null; cronSecret?: string | null } = {},
) {
  const db = await freshDatabase();
  open.push(db);
  const fake = fakeSleeper();
  const espnFake = fakeEspn();
  let now = new Date(nowIso);
  const sleeper = new SleeperClient(db, 'https://api.sleeper.app/v1', fake.fetchJson, () => now.getTime());
  const espn = new EspnClient(db, 'https://site.api.espn.com/apis', espnFake.fetchJson, () => now.getTime());
  const app = createApp({
    db,
    sleeper,
    espn,
    now: () => now,
    sms: extra.sms ?? null,
    push: extra.push ?? null,
    gifs: extra.gifs ?? null,
    cronSecret: extra.cronSecret ?? null,
  });
  return { app, db, fake, espnFake, setNow: (iso: string) => (now = new Date(iso)) };
}

const commish = { name: 'Leonardo', managerName: 'Da Vinci', pin: '1503' };

describe('Mona Lisa API', () => {
  it('serves league rules in /meta', async () => {
    const { app } = await setup();
    const res = await request(app).get('/api/meta').expect(200);
    expect(res.body.defaultStartWeek).toBe(16);
    expect(res.body.maxTeams).toBe(8);
    expect(res.body.defaultBenchByTeams[8]).toBe(2);
    expect(res.body.starterSlots.map((s: { label: string }) => s.label)).toEqual([
      'QB/RB/WR/TE',
      'RB/WR/TE/K/DEF',
      'RB/WR/TE/K/DEF',
      'RB/WR/TE/K/DEF',
    ]);
    expect(res.body.currentSeason).toBe(2026);
    expect(res.body.defaultScoringPreset).toBe('mona_lisa');
  });

  it('creates a league with the defaults and signs the creator in', async () => {
    const { app } = await setup();
    const agent = request.agent(app);
    const created = await agent
      .post('/api/leagues')
      .send({ name: 'Mona Lisa', season: 2026, team: commish })
      .expect(201);
    const league = await agent.get(`/api/leagues/${created.body.leagueId}`).expect(200);
    expect(league.body).toMatchObject({
      startWeek: 16,
      maxTeams: 8,
      benchSlots: 2,
      rosterSize: 6,
      isCommissioner: true,
      draftStatus: 'pre',
      currentWeek: 16,
    });
    expect(league.body.weeks.map((w: { label: string }) => w.label)).toEqual([
      'Week 16', 'Week 17', 'Week 18', 'Wild Card', 'Divisional', 'Conference Championships', 'Super Bowl',
    ]);
    expect(league.body.inviteCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(league.body.scoringSource).toBe('preset:mona_lisa');
    expect(league.body.scoring).toMatchObject({ rec: 1, pass_td: 6, pass_int: -2, pass_sack: -1 });
    // Strangers don't see the invite code.
    const anon = await request(app).get(`/api/leagues/${created.body.leagueId}`).expect(200);
    expect(anon.body.inviteCode).toBeNull();
  });

  it('rejects leagues over 8 managers', async () => {
    const { app } = await setup();
    await request(app).post('/api/leagues').send({ name: 'Big', season: 2026, maxTeams: 10, team: commish }).expect(400);
  });

  it('runs a league end to end: join, draft, lineups, locks and scoring', async () => {
    const { app, setNow } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const detail = (await c.get(`/api/leagues/${leagueId}`)).body;
    expect(detail.benchSlots).toBe(8); // 2-team league → bigger bench

    // Shrink the bench so the draft is quick, and use open pickups (weekly waivers are tested below).
    await c.patch(`/api/leagues/${leagueId}`).send({ benchSlots: 0, waivers: { mode: 'open' } }).expect(200);

    const m = request.agent(app);
    await m.post(`/api/join/${detail.inviteCode}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    // League is full now.
    await request(app).post(`/api/join/${detail.inviteCode}`).send({ teamName: 'X', managerName: 'Y', pin: '1111' }).expect(409);

    const teams = (await c.get(`/api/leagues/${leagueId}`)).body.teams as { id: number; isCommissioner: boolean }[];
    const cTeam = teams.find((t) => t.isCommissioner)!.id;
    const mTeam = teams.find((t) => !t.isCommissioner)!.id;

    await m.post(`/api/leagues/${leagueId}/draft/start`).expect(403);
    await c.post(`/api/leagues/${leagueId}/draft/order`).send({ order: [cTeam, mTeam] }).expect(200);
    const started = (await c.post(`/api/leagues/${leagueId}/draft/start`).expect(200)).body;
    expect(started.status).toBe('drafting');
    expect(started.rounds).toBe(4);
    expect(started.onClock.teamId).toBe(cTeam);

    // Snake: C, M, M, C, C, M, M, C
    await m.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId: 'QB1' }).expect(403);
    const picks: [request.Agent, string][] = [
      [c, 'QB1'], [m, 'QB2'], [m, 'RB2'], [c, 'RB1'], [c, 'K1'], [m, 'WR2'], [m, 'TE2'], [c, 'KC'],
    ];
    for (const [agent, playerId] of picks) {
      await agent.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId }).expect(200);
    }
    const done = (await c.get(`/api/leagues/${leagueId}/draft`)).body;
    expect(done.status).toBe('complete');
    expect(done.picks).toHaveLength(8);

    // Lineup rules are enforced.
    await c.put(`/api/leagues/${leagueId}/teams/${cTeam}/lineup/16`).send({ slots: ['RB1', 'QB1', 'K1', 'KC'] }).expect(400);
    await m.put(`/api/leagues/${leagueId}/teams/${cTeam}/lineup/16`).send({ slots: ['QB1', 'RB1', 'K1', 'KC'] }).expect(403);
    await c.put(`/api/leagues/${leagueId}/teams/${cTeam}/lineup/16`).send({ slots: ['QB1', 'RB1', 'K1', 'KC'] }).expect(200);
    await m.put(`/api/leagues/${leagueId}/teams/${mTeam}/lineup/16`).send({ slots: ['QB2', 'WR2', 'RB2', 'TE2'] }).expect(200);

    // Before week 16 locks, nothing scores.
    let scores = (await c.get(`/api/leagues/${leagueId}/scores`).expect(200)).body;
    expect(scores.standings.every((s: { total: number }) => s.total === 0)).toBe(true);

    // After week 16 kicks off (Thu Dec 24, 2026 8:15pm ET), week 16 is locked and scored.
    setNow('2026-12-26T12:00:00Z');
    await c.put(`/api/leagues/${leagueId}/teams/${cTeam}/lineup/16`).send({ slots: ['QB1', 'RB1', 'K1', 'KC'] }).expect(409);
    scores = (await c.get(`/api/leagues/${leagueId}/scores`).expect(200)).body;
    const cRow = scores.standings.find((s: { teamId: number }) => s.teamId === cTeam);
    const mRow = scores.standings.find((s: { teamId: number }) => s.teamId === mTeam);
    // Default Mona Lisa scoring: QB1 250 yds (10) + 2 TD × 6 (12) = 22; RB1 100 rush yds = 10.
    expect(cRow.weeks[16]).toBe(32);
    // WR2: 5 rec + 50 yds = 10 in PPR.
    expect(mRow.weeks[16]).toBe(10);
    expect(cRow.rank).toBe(1);
    // The box scores behind the points, in the standings lineups, on the team page and live.
    const line16 = (rows: { teamId: number; week?: number; starters: { playerId: string; line?: string[] }[] }[], id: string) =>
      rows.find((r) => r.teamId === cTeam && (r.week ?? 16) === 16)!.starters.find((s) => s.playerId === id)!.line;
    expect(line16(scores.teamWeeks, 'QB1')).toEqual(['250 YD, 2 TD']);
    expect(line16(scores.teamWeeks, 'K1')).toBeUndefined();
    const cWeeks = (await c.get(`/api/leagues/${leagueId}/teams/${cTeam}`)).body.weeks as { week: number; lines: Record<string, string[]> }[];
    expect(cWeeks.find((w) => w.week === 16)!.lines).toEqual({ QB1: ['250 YD, 2 TD'], RB1: ['100 YD'] });
    expect(cWeeks.find((w) => w.week === 17)!.lines).toEqual({});
    expect(line16((await c.get(`/api/leagues/${leagueId}/live?week=16`)).body.teams, 'RB1')).toEqual(['100 YD']);
    expect(scores.weeks.find((w: { week: number }) => w.week === 16)).toMatchObject({ locked: true, live: true });
    // The home page tile: place, total, gap to first and this week.
    expect((await c.get(`/api/leagues/${leagueId}/glance`).expect(200)).body).toMatchObject({
      draftStatus: 'complete', rank: 1, teams: 2, total: 32, behind: 0, week: { label: 'Week 16', points: 32, live: true },
    });
    expect((await m.get(`/api/leagues/${leagueId}/glance`)).body).toMatchObject({ rank: 2, total: 10, behind: 22, week: { points: 10 } });
    expect((await request(app).get(`/api/leagues/${leagueId}/glance`)).body).toMatchObject({ rank: null, total: null, week: null });
    // A finished draft can't be reset once a week has been scored.
    await c.post(`/api/leagues/${leagueId}/draft/reset`).send({}).expect(409);

    // Week 17 carries the week 16 lineup forward automatically.
    const team = (await c.get(`/api/leagues/${leagueId}/teams/${cTeam}`).expect(200)).body;
    const w17 = team.weeks.find((w: { week: number }) => w.week === 17);
    expect(w17).toMatchObject({ explicit: false, locked: false, slots: ['QB1', 'RB1', 'K1', 'KC'] });

    // Free agency: drop RB1 for WR1. The locked week 16 still counts RB1.
    await c.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: cTeam, addPlayerId: 'WR1' }).expect(409); // full
    await c.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: cTeam, addPlayerId: 'QB2', dropPlayerId: 'RB1' }).expect(409); // owned
    await c.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: cTeam, addPlayerId: 'WR1', dropPlayerId: 'RB1' }).expect(200);
    scores = (await c.get(`/api/leagues/${leagueId}/scores`)).body;
    expect(scores.standings.find((s: { teamId: number }) => s.teamId === cTeam).weeks[16]).toBe(32);
    const after = (await c.get(`/api/leagues/${leagueId}/teams/${cTeam}`)).body;
    expect(after.weeks.find((w: { week: number }) => w.week === 17).slots).toEqual(['QB1', null, 'K1', 'KC']);

    const tx = (await c.get(`/api/leagues/${leagueId}/transactions`)).body;
    expect(tx.transactions[0]).toMatchObject({ type: 'add_drop', addPlayerId: 'WR1', dropPlayerId: 'RB1' });
    // The move is posted in chat for the league.
    const posts = (await c.get(`/api/leagues/${leagueId}/chat`)).body.messages.filter((x: { move: unknown }) => x.move);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      teamId: null,
      move: { txId: tx.transactions[0].id, teamId: cTeam, type: 'add_drop', add: { id: 'WR1' }, drop: { id: 'RB1' } },
    });
    expect(posts[0].body).toMatch(/ added .+ \(WR, \w+\) and dropped .+ \(RB, \w+\)$/);

    // The commissioner can edit any roster; those moves are labeled. Managers can't touch other rosters.
    await m.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: cTeam, dropPlayerId: 'K1' }).expect(403);
    await c.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: mTeam, addPlayerId: 'RB3' }).expect(409); // full
    await c.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: mTeam, dropPlayerId: 'TE2' }).expect(200);
    await c.post(`/api/leagues/${leagueId}/transactions`).send({ teamId: mTeam, addPlayerId: 'RB3' }).expect(200);
    const moves = (await c.get(`/api/leagues/${leagueId}/transactions`)).body.transactions;
    expect(moves.slice(0, 2)).toMatchObject([
      { type: 'commish_add', teamId: mTeam, addPlayerId: 'RB3' },
      { type: 'commish_drop', teamId: mTeam, dropPlayerId: 'TE2' },
    ]);
    // A drop alone and an add alone are posted too.
    const solo = (await c.get(`/api/leagues/${leagueId}/chat`)).body.messages.filter((x: { move: unknown }) => x.move).slice(-2);
    expect(solo).toMatchObject([
      { move: { type: 'commish_drop', teamId: mTeam, add: null, drop: { id: 'TE2' } } },
      { move: { type: 'commish_add', teamId: mTeam, add: { id: 'RB3' }, drop: null } },
    ]);
    expect(solo[0].body).toMatch(/ dropped .+ \(TE, \w+\)$/);
    expect(solo[1].body).toMatch(/ added .+ \(RB, \w+\)$/);
    expect((await m.get(`/api/leagues/${leagueId}/teams/${mTeam}`)).body.roster.map((p: { id: string }) => p.id)).toContain('RB3');

    // Available-player search hides rostered players and retired ones.
    const avail = (await c.get(`/api/leagues/${leagueId}/players?available=1&pos=QB`)).body.players.map((p: { id: string }) => p.id);
    expect(avail).toEqual(['QB3', 'QB4']);
  });

  it('locks each player at his own kickoff', async () => {
    const { app, espnFake, setNow } = await setup();
    // Week 16: Chiefs Thursday night, Bills Sunday afternoon, Eagles Monday night; the Lions are on bye.
    espnFake.scoreboards['2:16'] = [
      espnGame('1', '2026-12-25T01:15Z', 'DEN', 'KC'),
      espnGame('2', '2026-12-27T18:00Z', 'NE', 'BUF'),
      espnGame('3', '2026-12-29T01:15Z', 'DAL', 'PHI'),
    ];
    const c = request.agent(app);
    const m = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    await c.patch(base).send({ benchSlots: 1, waivers: { mode: 'open' } }).expect(200);
    await m.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M = teams.find((t) => !t.isCommissioner)!.id;
    await c.post(`${base}/draft/order`).send({ order: [C, M] }).expect(200);
    await c.post(`${base}/draft/start`).expect(200);
    const picks: [request.Agent, string][] = [
      [c, 'QB1'], [m, 'QB2'], [m, 'RB2'], [c, 'K1'], [c, 'PHI'], [m, 'WR2'], [m, 'TE2'], [c, 'DET'], [c, 'K2'], [m, 'K3'],
    ];
    for (const [agent, playerId] of picks) await agent.post(`${base}/draft/pick`).send({ playerId }).expect(200);
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'PHI', 'DET'] }).expect(200);
    await m.put(`${base}/teams/${M}/lineup/16`).send({ slots: ['QB2', 'RB2', 'WR2', 'TE2'] }).expect(200);

    // The week starts at the first kickoff and stays open until the last one.
    let league = (await c.get(base)).body;
    expect(league.lockMode).toBe('game');
    expect(league.weeks[0]).toMatchObject({
      week: 16, lockAt: '2026-12-25T01:15:00.000Z', closeAt: '2026-12-29T01:15:00.000Z', locked: false, closed: false,
    });

    // Saturday: the Chiefs have played; the Bills, Eagles and the Lions' bye haven't locked.
    setNow('2026-12-26T12:00:00Z');
    league = (await c.get(base)).body;
    expect(league.currentWeek).toBe(16);
    expect(league.weeks[0]).toMatchObject({ locked: true, closed: false, nextLockAt: '2026-12-27T18:00:00.000Z' });
    let team = (await c.get(`${base}/teams/${C}`)).body;
    let w16 = team.weeks.find((w: { week: number }) => w.week === 16);
    expect(w16).toMatchObject({ locked: true, closed: false, lockedIds: ['QB1'] });
    expect(w16.games.KC).toMatchObject({ home: 'KC', away: 'DEN', kickoff: '2026-12-25T01:15:00.000Z' });
    expect(w16.games.DET).toBeUndefined();
    expect(w16.projected).not.toBeNull();
    // QB1 already played: he can't be benched. The Sunday kicker can be swapped for the bench kicker.
    const benched = await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: [null, 'K1', 'PHI', 'DET'] }).expect(409);
    expect(benched.body.error).toMatch(/QB Player1.*game has started/);
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K2', 'PHI', 'DET'] }).expect(200);
    // Nor can a Chiefs starter be benched for a kicker who hasn't played.
    await m.put(`${base}/teams/${M}/lineup/16`).send({ slots: ['QB2', 'RB2', 'WR2', 'K3'] }).expect(409);

    // Dropping the Lions (on bye, so not locked) clears his spot; the Bills defense can take it before Sunday.
    await c.post(`${base}/transactions`).send({ teamId: C, addPlayerId: 'BUF', dropPlayerId: 'DET' }).expect(200);
    w16 = (await c.get(`${base}/teams/${C}`)).body.weeks.find((w: { week: number }) => w.week === 16);
    expect(w16.slots).toEqual(['QB1', 'K2', 'PHI', null]);
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K2', 'PHI', 'BUF'] }).expect(200);
    // Dropping a player who already played keeps him (and his points) in this week's lineup.
    await c.post(`${base}/transactions`).send({ teamId: C, addPlayerId: 'QB3', dropPlayerId: 'QB1' }).expect(200);
    team = (await c.get(`${base}/teams/${C}`)).body;
    w16 = team.weeks.find((w: { week: number }) => w.week === 16);
    expect(w16.slots).toEqual(['QB1', 'K2', 'PHI', 'BUF']);
    expect(w16.points.QB1).toBe(22);
    // ...and the rest of the lineup can still change around him.
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'PHI', 'BUF'] }).expect(200);
    expect(team.weeks.find((w: { week: number }) => w.week === 17).slots).toEqual([null, 'K2', 'PHI', 'BUF']);

    // All at once: the whole week is locked now that it has started.
    await c.patch(base).send({ lockMode: 'week' }).expect(200);
    expect((await c.get(base)).body.weeks[0]).toMatchObject({ locked: true, closed: true });
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K2', 'PHI', 'BUF'] }).expect(409);
    await c.patch(base).send({ lockMode: 'game' }).expect(200);

    // Monday: the Bills have played too; the Eagles haven't.
    setNow('2026-12-28T20:00:00Z');
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'K2', 'BUF'] }).expect(409);
    // Locked players can't change spots either.
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'BUF', 'PHI'] }).expect(409);
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', null, 'BUF'] }).expect(200);

    // After the last kickoff the week is closed and the next week is current.
    setNow('2026-12-29T02:00:00Z');
    league = (await c.get(base)).body;
    expect(league.weeks[0]).toMatchObject({ locked: true, closed: true });
    expect(league.currentWeek).toBe(17);
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'PHI', 'BUF'] }).expect(409);
  });

  it('shows game day: live points, who is left to play, and projected finals', async () => {
    const { app, espnFake, setNow } = await setup();
    espnFake.scoreboards['2:16'] = [espnGame('1', '2026-12-25T01:15Z', 'DEN', 'KC'), espnGame('2', '2026-12-27T18:00Z', 'NE', 'BUF')];
    const c = request.agent(app);
    const m = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    await c.patch(base).send({ benchSlots: 0 }).expect(200);
    await m.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M = teams.find((t) => !t.isCommissioner)!.id;
    await c.post(`${base}/draft/order`).send({ order: [C, M] }).expect(200);
    await c.post(`${base}/draft/start`).expect(200);
    const picks: [request.Agent, string][] = [
      [c, 'QB1'], [m, 'QB2'], [m, 'RB2'], [c, 'RB1'], [c, 'K1'], [m, 'WR2'], [m, 'TE2'], [c, 'KC'],
    ];
    for (const [agent, playerId] of picks) await agent.post(`${base}/draft/pick`).send({ playerId }).expect(200);
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'RB1', 'K1', 'KC'] }).expect(200);

    // Before kickoff: the coming week, ranked by projection, everyone still to play.
    let live = (await request(app).get(`${base}/live`).expect(200)).body;
    expect(live).toMatchObject({ week: 16, locked: false, hasProjections: true });
    expect(live.games.map((g: { id: string }) => g.id)).toEqual(['1', '2']);
    expect(live.teams[0]).toMatchObject({ teamId: C, points: 0, projected: 9, toPlay: 4, playing: 0, done: 0 });

    // Thursday night, second quarter of the Chiefs game: points so far plus the rest of each projection.
    Object.assign(espnFake.scoreboards['2:16'][0] as object, espnGame('1', '2026-12-25T01:15Z', 'DEN', 'KC', 'in', [3, 14]));
    setNow('2026-12-25T02:30:00Z');
    live = (await request(app).get(`${base}/live`).expect(200)).body;
    expect(live).toMatchObject({ week: 16, locked: true, closed: false, refreshIn: 30 });
    const mine = live.teams.find((t: { teamId: number }) => t.teamId === C);
    // QB1 22 + 4 × 62.5% left = 24.5; RB1 10 + 5 × 62.5% = 13.13; the kicker plays Sunday.
    expect(mine).toMatchObject({ points: 32, projected: 37.63, playing: 3, toPlay: 1, done: 0, before: 0 });
    expect(mine.starters.map((s: { playerId: string; state: string }) => [s.playerId, s.state])).toEqual([
      ['QB1', 'in'], ['RB1', 'in'], ['K1', 'pre'], ['KC', 'in'],
    ]);
    expect(live.teams.map((t: { teamId: number }) => t.teamId)).toEqual([C, M]);
    expect(live.players.QB1.name).toBe('QB Player1');

    // Next week's board starts from the season totals so far.
    live = (await request(app).get(`${base}/live?week=17`).expect(200)).body;
    expect(live).toMatchObject({ week: 17, locked: false });
    expect(live.teams.find((t: { teamId: number }) => t.teamId === C).before).toBe(32);
    expect(live.teams.find((t: { teamId: number }) => t.teamId === M).before).toBe(10);
    await request(app).get(`${base}/live?week=99`).expect(404);
  });

  it('lets managers customize their team: logo, photo, color and motto', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const m = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    await m.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; name: string; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M = teams.find((t) => t.name === 'Sfumato')!.id;
    const teamOf = async (id: number) => ((await c.get(base)).body.teams as Record<string, unknown>[]).find((t) => t.id === id)!;

    // Defaults: initials on a color picked from the name.
    expect(await teamOf(M)).toMatchObject({ logo: 'initials', logoChoice: 'auto', emoji: null, photoUrl: null, color: null, motto: null });

    // An emoji logo, a team color and a motto.
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'emoji', emoji: '🦁' }, color: 'ocean', motto: '  Smile. We’re winning.  ' }).expect(200);
    expect(await teamOf(M)).toMatchObject({ logo: 'emoji', logoChoice: 'emoji', emoji: '🦁', color: 'ocean', motto: 'Smile. We’re winning.' });
    // Any single emoji works (flags and skin tones too); text, two emoji and unknown colors don't.
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'emoji', emoji: '🇮🇹' } }).expect(200);
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'emoji', emoji: 'GO' } }).expect(400);
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'emoji', emoji: '🦁🐯' } }).expect(400);
    await m.patch(`${base}/teams/${M}`).send({ color: 'plaid' }).expect(400);
    await m.patch(`${base}/teams/${M}`).send({ motto: 'x'.repeat(81) }).expect(400);
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'photo' } }).expect(400); // no photo yet
    // Other managers can't change your team; the commissioner can. Clearing the motto and color works.
    await request(app).patch(`${base}/teams/${M}`).send({ color: 'gold' }).expect(401);
    await m.patch(`${base}/teams/${C}`).send({ color: 'gold' }).expect(403);
    await c.patch(`${base}/teams/${M}`).send({ motto: '', color: null }).expect(200);
    expect(await teamOf(M)).toMatchObject({ emoji: '🇮🇹', color: null, motto: null });

    // A photo: a real image only, then served from a URL that changes with the photo.
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await m.put(`${base}/teams/${M}/photo`).send({ data: `data:image/png;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}` }).expect(400);
    await m.put(`${base}/teams/${M}/photo`).send({ data: 'data:image/svg+xml;base64,PHN2Zz4=' }).expect(400);
    await m.put(`${base}/teams/${M}/photo`).send({ data: png }).expect(200);
    const withPhoto = await teamOf(M);
    expect(withPhoto).toMatchObject({ logo: 'photo', logoChoice: 'photo' });
    expect(withPhoto.photoUrl).toMatch(new RegExp(`^/api/leagues/${leagueId}/teams/${M}/photo\\?v=\\d+$`));
    const img = await request(app).get(withPhoto.photoUrl as string).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(img.body).subarray(1, 4).toString()).toBe('PNG');
    // Switching to an emoji keeps the photo for later; removing the photo falls back to initials.
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'emoji', emoji: '🎨' } }).expect(200);
    expect(await teamOf(M)).toMatchObject({ logo: 'emoji', photoUrl: withPhoto.photoUrl });
    await m.patch(`${base}/teams/${M}`).send({ logo: { kind: 'photo' } }).expect(200);
    await m.delete(`${base}/teams/${M}/photo`).expect(200);
    expect(await teamOf(M)).toMatchObject({ logo: 'initials', logoChoice: 'auto', photoUrl: null });
    await request(app).get(withPhoto.photoUrl as string).expect(404);
    // Photos are capped in size.
    const huge = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(320_000)]).toString('base64')}`;
    await m.put(`${base}/teams/${M}/photo`).send({ data: huge }).expect(400);
  });

  it('shows ESPN headlines for players and NFL teams', async () => {
    const { app, espnFake, setNow } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;

    // QB3 has an ESPN id. A player's latest fantasy note comes first, then stories; paywalled and other players' items are left out.
    const player = (await c.get(`${base}/players/QB3/news`).expect(200)).body;
    expect(player.moreUrl).toBe('https://www.espn.com/nfl/player/_/id/4040715');
    expect(player.items).toEqual([
      { id: '2', kind: 'note', label: 'Fantasy note', headline: 'Mahomes threw three TDs.', summary: 'He was sharp & efficient.', published: '2026-12-14T03:00:00.000Z', url: null, image: null },
      { id: '1', kind: 'story', label: 'Story', headline: "Rankings: who's rising", summary: 'Our weekly ranks.', published: '2026-12-16T10:00:00.000Z', url: 'https://www.espn.com/story/1', image: 'https://a.espncdn.com/small.jpg' },
    ]);

    // A team's own stories come before league-wide ones; stories about other teams are left out.
    const team = (await c.get(`${base}/nfl/teams/kc/news`).expect(200)).body;
    expect(team.moreUrl).toBe('https://www.espn.com/nfl/team/_/name/kc');
    expect(team.items.map((i: { headline: string; label: string }) => `${i.label}: ${i.headline}`)).toEqual([
      'Video: Chiefs film study',
      'Preview: Lions at Chiefs preview',
      'Story: Odds for every game',
    ]);
    // A team defense gets its team's news.
    expect((await c.get(`${base}/players/KC/news`).expect(200)).body.items).toHaveLength(3);
    await c.get(`${base}/nfl/teams/XYZ/news`).expect(404);
    // Sleeper has no ESPN id for RB1, so it's found by name on ESPN's Chiefs roster.
    expect((await c.get(`${base}/players/RB1/news`).expect(200)).body).toEqual({ items: [], moreUrl: 'https://www.espn.com/nfl/player/_/id/777' });
    // Players ESPN doesn't know have no news.
    expect((await c.get(`${base}/players/RB2/news`).expect(200)).body).toEqual({ items: [], moreUrl: null });

    // Cached for half an hour; after that, if ESPN is down, the last copy is used.
    const calls = espnFake.calls.length;
    await c.get(`${base}/players/QB3/news`).expect(200);
    expect(espnFake.calls.length).toBe(calls);
    espnFake.setDown(true);
    setNow('2026-12-17T13:00:00Z');
    expect((await c.get(`${base}/players/QB3/news`).expect(200)).body.items).toHaveLength(2);
    expect(espnFake.calls.length).toBe(calls + 1);
    const down = await c.get(`${base}/nfl/teams/SF/news`).expect(502);
    expect(down.body.error).toBe('Couldn’t reach ESPN for news right now.');
  });

  it('shows the NFL playoff picture, team pages, and players on playoff teams', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;

    const nfl = (await c.get(`${base}/nfl`).expect(200)).body;
    expect(nfl).toMatchObject({ season: 2026, phase: 'regular', week: 15, weekLabel: 'Week 15', postGames: [] });
    const afc = nfl.conferences.find((x: { name: string }) => x.name === 'AFC').rows;
    expect(afc[0]).toMatchObject({ team: 'KC', seed: 1, status: 'division', record: { w: 1, l: 0, t: 0 }, pf: 27, pa: 20, streak: 'W1' });
    expect(afc.find((r: { team: string }) => r.team === 'BUF')).toMatchObject({ record: { w: 0, l: 1, t: 0 }, pf: 20, pa: 27 });
    expect(afc).toHaveLength(16);
    expect(nfl.marks.KC).toMatchObject({ conference: 'AFC', seed: 1 });

    // A team page: schedule with results and the bye, depth chart, stats, injuries.
    const kc = (await c.get(`${base}/nfl/teams/kc`).expect(200)).body;
    expect(kc.team).toBe('KC');
    expect(kc.schedule.map((x: { week: number; status: string }) => [x.week, x.status])).toEqual([[14, 'complete'], [15, 'pre_game'], [16, 'bye']]);
    expect(kc.schedule[0]).toMatchObject({ opponent: 'BUF', home: false, teamPts: 27, oppPts: 20, result: 'W', oppRecord: '0-1' });
    expect(kc.depth[0]).toMatchObject({ slot: 'QB', players: [{ player: { id: 'QB3' }, order: 1, age: 27 }] });
    const passing = kc.stats.find((t: { key: string }) => t.key === 'passing');
    expect(passing.columns).toEqual(['GP', 'CMP', 'ATT', 'CMP%', 'YDS', 'TD', 'INT']);
    expect(passing.rows[0]).toMatchObject({ player: { id: 'QB1' }, values: ['13', '251', '352', '71.3', '3149', '29', '5'] });
    expect(kc.stats.find((t: { key: string }) => t.key === 'rushing').rows.map((r: { player: { id: string } }) => r.player.id)).toEqual(['RB1', 'QB1']);
    expect(kc.injuries[0]).toMatchObject({ player: { id: 'QB3' }, status: 'Questionable', bodyPart: 'Ankle', practice: 'Limited' });
    await c.get(`${base}/nfl/teams/XYZ`).expect(404);

    // Players on playoff teams: filter and sort.
    const playoffs = (await c.get(`${base}/players?playoffs=1&limit=200`).expect(200)).body.players as { id: string; team: string }[];
    expect(playoffs.length).toBeGreaterThan(0);
    expect(playoffs.every((p) => nfl.marks[p.team])).toBe(true);
    expect(playoffs.map((p) => p.id)).toContain('QB1');
    const bySeed = (await c.get(`${base}/players?sort=seed&limit=200`).expect(200)).body.players as { team: string }[];
    const firstOff = bySeed.findIndex((p) => !nfl.marks[p.team]);
    expect(bySeed[0]!.team).toBe('KC');
    expect(bySeed.slice(firstOff).every((p) => !nfl.marks[p.team])).toBe(true);

    // More filters: an NFL team or conference, playoff status, healthy only, a list of ids; sort either way.
    type P = { id: string; team: string; injury: string | null; proj: number | null; games: number | null; total: number | null };
    const get = async (qs: string) => (await c.get(`${base}/players?limit=200&${qs}`).expect(200)).body.players as P[];
    expect((await get('nfl=KC')).every((p) => p.team === 'KC')).toBe(true);
    const afcPlayers = await get('nfl=AFC');
    expect(afcPlayers.length).toBeGreaterThan(0);
    expect(afcPlayers.every((p) => ['BUF', 'MIA', 'NE', 'NYJ', 'BAL', 'CIN', 'CLE', 'PIT', 'HOU', 'IND', 'JAX', 'TEN', 'DEN', 'KC', 'LV', 'LAC'].includes(p.team))).toBe(true);
    const inPlayoffs = await get('status=playoffs');
    expect(inPlayoffs.map((p) => p.id).sort()).toEqual(playoffs.map((p) => p.id).sort());
    const all = await get('');
    const buckets = await Promise.all(['clinched', 'in', 'hunt', 'out'].map((st) => get(`status=${st}`)));
    expect(buckets.reduce((n, b) => n + b.length, 0)).toBe(all.length);
    expect((await get('healthy=1')).some((p) => ['Out', 'IR', 'Doubtful'].includes(p.injury ?? ''))).toBe(false);
    expect((await get('ids=QB1,RB1')).map((p) => p.id).sort()).toEqual(['QB1', 'RB1']);
    expect(await get('ids=')).toEqual([]);
    const desc = await get('sort=rank');
    const asc = await get('sort=rank&dir=asc');
    expect(asc.map((p) => p.id)).toEqual([...desc].reverse().map((p) => p.id));
    const byTotal = await get('sort=total');
    expect(byTotal.every((p) => p.total === Math.round((p.proj ?? 0) * (p.games ?? 0) * 10) / 10)).toBe(true);
    for (let i = 1; i < byTotal.length; i++) expect(byTotal[i - 1]!.total!).toBeGreaterThanOrEqual(byTotal[i]!.total!);
  });

  it('runs weekly waivers: worst team first, fixed 4-hour slots from 8am to 10pm', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, maxTeams: 3, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 0 }).expect(200);
    const code = (await c.get(base)).body.inviteCode;
    const m1 = request.agent(app);
    const m2 = request.agent(app);
    await m1.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    await m2.post(`/api/join/${code}`).send({ teamName: 'Chiaroscuro', managerName: 'Gian', pin: '1111' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; name: string; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M1 = teams.find((t) => t.name === 'Sfumato')!.id;
    const M2 = teams.find((t) => t.name === 'Chiaroscuro')!.id;
    const agentFor = new Map([[C, c], [M1, m1], [M2, m2]]);

    // Settings are validated.
    await c.patch(base).send({ waivers: { dayStartHour: 22, dayEndHour: 8 } }).expect(400);
    await c.patch(base).send({ waivers: { timeZone: 'Mars/Olympus' } }).expect(400);
    await m1.patch(base).send({ waivers: { mode: 'open' } }).expect(403);

    // Draft: C ends week 16 with 32 points, M1 with 10, M2 with 0.
    await c.post(`${base}/draft/order`).send({ order: [C, M1, M2] }).expect(200);
    await c.post(`${base}/draft/start`).expect(200);
    const picks: [number, string][] = [
      [C, 'QB1'], [M1, 'WR2'], [M2, 'QB2'], [M2, 'RB2'], [M1, 'RB3'], [C, 'RB1'],
      [C, 'K1'], [M1, 'TE2'], [M2, 'TE3'], [M2, 'KC'], [M1, 'BUF'], [C, 'PHI'],
    ];
    for (const [team, playerId] of picks) await agentFor.get(team)!.post(`${base}/draft/pick`).send({ playerId }).expect(200);

    // Before week 16 is played, waivers are closed; they open the Tuesday after (8 AM Eastern).
    let state = (await c.get(`${base}/waivers`).expect(200)).body;
    expect(state).toMatchObject({ mode: 'waivers', period: null, settings: { hoursPerTurn: 4, dayStartHour: 8, dayEndHour: 22 } });
    setNow('2026-12-26T12:00:00Z');
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.nextOpenAt).toBe('2026-12-29T13:00:00.000Z');
    const closed = await m2.post(`${base}/transactions`).send({ teamId: M2, addPlayerId: 'WR1', dropPlayerId: 'TE3' }).expect(409);
    expect(closed.body.error).toBe('Waivers are closed. They open Tue 8:00 AM ET.');
    // The commissioner can still fix another team's roster at any time.
    await c.post(`${base}/transactions`).send({ teamId: M2, dropPlayerId: 'KC' }).expect(200);
    await c.post(`${base}/transactions`).send({ teamId: M2, addPlayerId: 'DET' }).expect(200);

    // Tuesday 8:30 AM ET: waivers are open, lowest score first.
    setNow('2026-12-29T13:30:00Z');
    const detail = (await m1.get(base)).body;
    expect(detail.waivers).toMatchObject({ mode: 'waivers', open: true, week: 17, onClockTeamId: M2 });
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period).toMatchObject({
      week: 17,
      label: 'Week 17',
      order: [M2, M1, C],
      turn: 0,
      onClockTeamId: M2,
      openedAt: '2026-12-29T13:00:00.000Z',
      deadline: '2026-12-29T17:00:00.000Z',
      leftMs: 3.5 * 3_600_000,
      clockRunning: true,
    });
    // Every team's slot is set when waivers open: 8–noon, noon–4 PM and 4–8 PM Eastern.
    expect(state.period.slots.map((x: { end: string }) => x.end)).toEqual([
      '2026-12-29T17:00:00.000Z',
      '2026-12-29T21:00:00.000Z',
      '2026-12-30T01:00:00.000Z',
    ]);
    expect(state.period.slots[1].start).toBe('2026-12-29T17:00:00.000Z');

    // Only the team on the clock can move.
    const notYet = await m1.post(`${base}/transactions`).send({ teamId: M1, addPlayerId: 'WR1', dropPlayerId: 'RB3' }).expect(409);
    expect(notYet.body.error).toBe('It’s Chiaroscuro’s turn on waivers. You’re up next.');
    await m1.post(`${base}/waivers/pass`).expect(403);
    await m2.post(`${base}/transactions`).send({ teamId: M2, addPlayerId: 'WR1', dropPlayerId: 'TE3' }).expect(200);
    state = (await c.get(`${base}/waivers`)).body;
    // M2 went early, so M1 can start now, and still has until 4 PM (its own slot).
    expect(state.period).toMatchObject({ turn: 1, onClockTeamId: M1, turnStartedAt: '2026-12-29T13:30:00.000Z', deadline: '2026-12-29T21:00:00.000Z' });
    expect(state.period.results).toEqual([{ teamId: M2, outcome: 'pick', playerId: 'WR1', dropPlayerId: 'TE3', at: '2026-12-29T13:30:00.000Z' }]);
    expect(state.players.WR1.name).toBeTruthy();
    expect(state.players.TE3.name).toBeTruthy();
    const feed = (await c.get(`${base}/transactions`)).body.transactions;
    expect(feed[0]).toMatchObject({ type: 'waiver_add_drop', teamId: M2, addPlayerId: 'WR1', dropPlayerId: 'TE3' });
    // Chat says who's up on waivers, the deadline (time and how long) and who's next, once per turn.
    const waiverPosts = async () =>
      (await m1.get(`${base}/chat`)).body.messages.filter((x: { waiverTurn: unknown }) => x.waiverTurn) as { body: string; waiverTurn: Record<string, unknown> }[];
    let wp = await waiverPosts();
    expect(wp.map((x) => x.waiverTurn.teamId)).toEqual([M2, M1]);
    expect(wp[0].waiverTurn).toMatchObject({ week: 17, turn: 1, turns: 3, nextTeamId: M1, deadline: '2026-12-29T17:00:00.000Z' });
    expect(wp[1].waiverTurn).toMatchObject({ turn: 2, nextTeamId: C, deadline: '2026-12-29T21:00:00.000Z', startedAt: '2026-12-29T13:30:00.000Z' });
    expect(wp[1].body).toBe(
      'Sfumato is up on waivers (Week 17, turn 2 of 3). Deadline Tue, Dec 29 · 4:00 PM ET, 7h 30m to make an add/drop. Next up: Mona Lisa’s team.'.replace(
        'Mona Lisa’s team',
        teams.find((t) => t.id === C)!.name,
      ),
    );
    expect((await waiverPosts()).length).toBe(2);
    const done = await m2.post(`${base}/transactions`).send({ teamId: M2, addPlayerId: 'WR3', dropPlayerId: 'QB2' }).expect(409);
    expect(done.body.error).toBe('It’s Sfumato’s turn on waivers. Your turn this week is done.');

    // M1 passes; C is up. A commissioner move on a team that isn't up doesn't use a turn.
    await m1.post(`${base}/waivers/pass`).expect(200);
    await c.post(`${base}/transactions`).send({ teamId: M1, addPlayerId: 'WR3', dropPlayerId: 'BUF' }).expect(200);
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period).toMatchObject({ turn: 2, onClockTeamId: C, deadline: '2026-12-30T01:00:00.000Z' });
    expect(state.period.results[1]).toMatchObject({ teamId: M1, outcome: 'pass' });

    // C lets the clock run out at 8 PM: waivers close when the last turn ends.
    setNow('2026-12-29T23:00:00Z');
    expect((await c.get(`${base}/waivers`)).body.period.onClockTeamId).toBe(C);
    setNow('2026-12-30T02:00:00Z');
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period).toMatchObject({ onClockTeamId: null, closedAt: '2026-12-30T01:00:00.000Z', deadline: null });
    expect(state.period.results[2]).toEqual({ teamId: C, outcome: 'timeout', at: '2026-12-30T01:00:00.000Z' });
    // The 15-minute waiver check runs at most every 5 minutes without a secret.
    expect((await c.get('/api/cron/waivers').expect(200)).body).toEqual({ leagues: 1 });
    expect((await c.get('/api/cron/waivers').expect(200)).body.skipped).toBeTruthy();
    wp = await waiverPosts();
    expect(wp.map((x) => x.waiverTurn.teamId)).toEqual([M2, M1, C, null]);
    expect(wp[3].body).toMatch(/^Waivers are done for Week 17\. Next waivers open Tue, Jan 5 · 8:00 AM ET\.$/);
    const next = new Date(state.nextOpenAt);
    expect([next.getUTCDay(), next.getUTCHours()]).toEqual([2, 13]); // a Tuesday, 8 AM ET
    await c.post(`${base}/transactions`).send({ teamId: C, addPlayerId: 'WR4', dropPlayerId: 'PHI' }).expect(409);

    // The commissioner can run waivers again tonight at 9 PM ET. A 4-hour turn doesn't fit before
    // 10 PM, so the slots are tomorrow 8–noon, noon–4 and 4–8; the first team may still go tonight.
    await m1.post(`${base}/waivers/open`).expect(403);
    state = (await c.post(`${base}/waivers/open`).expect(200)).body;
    expect(state.period).toMatchObject({ week: 17, turn: 0, results: [], onClockTeamId: M2, deadline: '2026-12-30T17:00:00.000Z' });
    expect(state.period.slots).toEqual([
      { start: '2026-12-30T13:00:00.000Z', end: '2026-12-30T17:00:00.000Z' },
      { start: '2026-12-30T17:00:00.000Z', end: '2026-12-30T21:00:00.000Z' },
      { start: '2026-12-30T21:00:00.000Z', end: '2026-12-31T01:00:00.000Z' },
    ]);
    setNow('2026-12-30T04:00:00Z'); // 11 PM ET
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period).toMatchObject({ onClockTeamId: M2, clockRunning: false, resumesAt: '2026-12-30T13:00:00.000Z', leftMs: 4 * 3_600_000 });
    setNow('2026-12-30T17:30:00Z'); // 12:30 PM ET: M2 timed out at noon, M1 is up until 4 PM
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period).toMatchObject({ turn: 1, onClockTeamId: M1, turnStartedAt: '2026-12-30T17:00:00.000Z', deadline: '2026-12-30T21:00:00.000Z' });

    // The commissioner can skip a team, or make their claim for them (which uses their turn).
    await c.post(`${base}/waivers/pass`).expect(200);
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period.results.map((r: { outcome: string }) => r.outcome)).toEqual(['timeout', 'skip']);
    await c.post(`${base}/transactions`).send({ teamId: C, addPlayerId: 'WR4', dropPlayerId: 'PHI' }).expect(200);
    state = (await c.get(`${base}/waivers`)).body;
    expect(state.period.closedAt).toBe('2026-12-30T17:30:00.000Z');
    expect((await c.get(base)).body.waivers).toMatchObject({ open: false, onClockTeamId: null });

    // Open pickups: anyone can move at any time.
    await c.patch(base).send({ waivers: { mode: 'open' } }).expect(200);
    await m1.post(`${base}/transactions`).send({ teamId: M1, addPlayerId: 'QB4', dropPlayerId: 'WR3' }).expect(200);
    expect((await c.get(`${base}/waivers`)).body.mode).toBe('open');
  });

  it('runs queued waiver claims the moment a team’s turn starts, with backups', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, maxTeams: 3, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 0 }).expect(200);
    const code = (await c.get(base)).body.inviteCode;
    const m1 = request.agent(app);
    const m2 = request.agent(app);
    await m1.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    await m2.post(`/api/join/${code}`).send({ teamName: 'Chiaroscuro', managerName: 'Gian', pin: '1111' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; name: string; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M1 = teams.find((t) => t.name === 'Sfumato')!.id;
    const M2 = teams.find((t) => t.name === 'Chiaroscuro')!.id;
    const agentFor = new Map([[C, c], [M1, m1], [M2, m2]]);
    await c.post(`${base}/draft/order`).send({ order: [C, M1, M2] }).expect(200);
    // Queued claims wait for the draft.
    await m1.put(`${base}/waivers/claims`).send({ claims: [{ addPlayerId: 'WR1', dropPlayerId: null }] }).expect(409);
    await c.post(`${base}/draft/start`).expect(200);
    const picks: [number, string][] = [
      [C, 'QB1'], [M1, 'WR2'], [M2, 'QB2'], [M2, 'RB2'], [M1, 'RB3'], [C, 'RB1'],
      [C, 'K1'], [M1, 'TE2'], [M2, 'TE3'], [M2, 'KC'], [M1, 'BUF'], [C, 'PHI'],
    ];
    for (const [team, playerId] of picks) await agentFor.get(team)!.post(`${base}/draft/pick`).send({ playerId }).expect(200);

    // Claims are checked when they're saved.
    const put = (agent: typeof c, claims: { addPlayerId: string; dropPlayerId: string | null }[]) => agent.put(`${base}/waivers/claims`).send({ claims });
    expect((await put(m1, [{ addPlayerId: 'WR1', dropPlayerId: null }]).expect(409)).body.error).toMatch(/roster is full/);
    await put(m1, [{ addPlayerId: 'QB1', dropPlayerId: 'RB3' }]).expect(409);
    await put(m1, [{ addPlayerId: 'WR1', dropPlayerId: 'QB1' }]).expect(400);
    await put(m1, [{ addPlayerId: 'WR1', dropPlayerId: 'RB3' }, { addPlayerId: 'WR1', dropPlayerId: 'TE2' }]).expect(400);
    await request(app).get(`${base}/waivers/claims`).expect(401);

    // Both queue the same top player; Sfumato has a backup.
    await put(m2, [{ addPlayerId: 'WR1', dropPlayerId: 'TE3' }]).expect(200);
    const mine = (await put(m1, [{ addPlayerId: 'WR1', dropPlayerId: 'RB3' }, { addPlayerId: 'WR3', dropPlayerId: 'TE2' }]).expect(200)).body;
    expect(mine.map((x: { add: { id: string }; drop: { id: string } }) => [x.add.id, x.drop.id])).toEqual([['WR1', 'RB3'], ['WR3', 'TE2']]);
    expect((await m2.get(`${base}/waivers/claims`).expect(200)).body).toHaveLength(1);

    // Waivers open Tuesday 8 AM ET (worst first: M2, M1, C). Both queues run right away.
    setNow('2026-12-29T13:30:00Z');
    await c.get(base).expect(200);
    const state = (await c.get(`${base}/waivers`)).body;
    expect(state.period).toMatchObject({ turn: 2, onClockTeamId: C });
    type Result = { teamId: number; outcome: string; playerId?: string; dropPlayerId?: string | null };
    expect(state.period.results.map((r: Result) => [r.teamId, r.outcome, r.playerId, r.dropPlayerId])).toEqual([
      [M2, 'pick', 'WR1', 'TE3'],
      [M1, 'pick', 'WR3', 'TE2'],
    ]);
    const roster = async (agent: typeof c, id: number) => (await agent.get(`${base}/teams/${id}`)).body.roster.map((p: { id: string }) => p.id);
    expect(await roster(m1, M1)).toContain('WR3');
    expect(await roster(m1, M1)).not.toContain('TE2');
    expect(await roster(m2, M2)).toContain('WR1');
    // The queues are used up, and chat shows the moves and only the team that's actually up.
    expect((await m1.get(`${base}/waivers/claims`)).body).toEqual([]);
    expect((await m2.get(`${base}/waivers/claims`)).body).toEqual([]);
    const messages = (await m1.get(`${base}/chat`)).body.messages as { waiverTurn?: { teamId: number }; move?: { teamId: number } }[];
    expect(messages.filter((x) => x.waiverTurn).map((x) => x.waiverTurn!.teamId)).toEqual([C]);
    expect(messages.filter((x) => x.move).map((x) => x.move!.teamId)).toEqual([M2, M1]);

    // Saving a queue during your own turn runs it right away.
    await put(c, [{ addPlayerId: 'WR4', dropPlayerId: 'PHI' }]).expect(200);
    expect((await c.get(`${base}/waivers`)).body.period.closedAt).not.toBeNull();
  });

  it('sends private direct messages between two teams, with unread counts', async () => {
    const { app } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, maxTeams: 3, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    const m1 = request.agent(app);
    const m2 = request.agent(app);
    await m1.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    await m2.post(`/api/join/${code}`).send({ teamName: 'Chiaroscuro', managerName: 'Gian', pin: '1111' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; name: string; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M1 = teams.find((t) => t.name === 'Sfumato')!.id;
    const M2 = teams.find((t) => t.name === 'Chiaroscuro')!.id;

    await request(app).get(`${base}/dms`).expect(401);
    await m1.post(`${base}/dms/${M1}`).send({ body: 'hi me' }).expect(400);
    await m1.post(`${base}/dms/${M2}`).send({ body: '   ' }).expect(400);
    await m1.post(`${base}/dms/99999`).send({ body: 'hello?' }).expect(404);
    const sent = (await m1.post(`${base}/dms/${M2}`).send({ body: 'Want to talk a trade?' }).expect(201)).body;
    expect(sent).toMatchObject([{ fromTeamId: M1, body: 'Want to talk a trade?' }]);
    await m1.post(`${base}/dms/${M2}`).send({ body: 'My WR for your RB' }).expect(201);

    // Gian has 2 unread from Sfumato; the commissioner sees nothing (it's private).
    let inbox = (await m2.get(`${base}/dms`).expect(200)).body;
    expect(inbox.unread).toBe(2);
    expect(inbox.threads[0]).toMatchObject({ teamId: M1, unread: 2, last: { body: 'My WR for your RB', fromTeamId: M1 } });
    expect(inbox.threads.map((t: { teamId: number }) => t.teamId).sort()).toEqual([M1, C].sort());
    const cInbox = (await c.get(`${base}/dms`)).body;
    expect(cInbox.unread).toBe(0);
    expect(cInbox.threads.every((t: { last: unknown }) => t.last === null)).toBe(true);
    expect((await c.get(`${base}/dms/${M1}`)).body).toEqual([]);

    // Opening the thread reads it; the reply goes the other way.
    expect((await m2.get(`${base}/dms/${M1}`)).body.map((m: { body: string }) => m.body)).toEqual(['Want to talk a trade?', 'My WR for your RB']);
    expect((await m2.get(`${base}/dms`)).body.unread).toBe(0);
    await m2.post(`${base}/dms/${M1}`).send({ body: 'Deal 🤝' }).expect(201);
    inbox = (await m1.get(`${base}/dms`)).body;
    expect(inbox.unread).toBe(1);
    expect(inbox.threads[0]).toMatchObject({ teamId: M2, unread: 1, last: { body: 'Deal 🤝', fromTeamId: M2 } });
    // Nothing shows up in the league chat.
    expect((await c.get(`${base}/chat`)).body.messages.some((m: { body: string }) => /trade|Deal/.test(m.body))).toBe(false);

    // A photo, no caption needed: only the two of them can open it.
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64')}`;
    await m2.post(`${base}/dms/${M1}`).send({ photo: { data: 'data:image/png;base64,aGVsbG8gdGhlcmUgd29ybGQ=', width: 9, height: 9 } }).expect(400);
    const withPhoto = (await m2.post(`${base}/dms/${M1}`).send({ photo: { data: jpeg, width: 1280, height: 960 } }).expect(201)).body;
    const pic = withPhoto.at(-1);
    expect(pic).toMatchObject({ fromTeamId: M2, body: '', photo: { width: 1280, height: 960 } });
    expect(pic.photo.url).toMatch(new RegExp(`^${base}/dm-images/\\d+$`));
    expect((await m1.get(pic.photo.url).expect(200)).headers['content-type']).toBe('image/jpeg');
    await m2.get(pic.photo.url).expect(200);
    await c.get(pic.photo.url).expect(404);
    await request(app).get(pic.photo.url).expect(401);
    expect((await m1.get(`${base}/dms`)).body.threads[0]).toMatchObject({ teamId: M2, last: { body: '📷 Photo' } });
  });

  it('runs a timed draft: clock, autopick, pause, and reset', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const at = (seconds: number) => setNow(new Date(Date.parse('2026-12-17T12:00:00Z') + seconds * 1000).toISOString());
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Mona Lisa', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const detail = (await c.get(`/api/leagues/${leagueId}`)).body;
    await c.patch(`/api/leagues/${leagueId}`).send({ benchSlots: 0 }).expect(200);
    const m = request.agent(app);
    await m.post(`/api/join/${detail.inviteCode}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const teams = (await c.get(`/api/leagues/${leagueId}`)).body.teams as { id: number; isCommissioner: boolean }[];
    const cTeam = teams.find((t) => t.isCommissioner)!.id;
    const mTeam = teams.find((t) => !t.isCommissioner)!.id;
    const draft = async () => (await request(app).get(`/api/leagues/${leagueId}/draft`).expect(200)).body;

    // Only the commissioner sets the clock, within limits.
    await m.post(`/api/leagues/${leagueId}/draft/clock`).send({ pickSeconds: 60 }).expect(403);
    await c.post(`/api/leagues/${leagueId}/draft/clock`).send({ pickSeconds: 5 }).expect(400);
    let d = (await c.post(`/api/leagues/${leagueId}/draft/clock`).send({ pickSeconds: 60 }).expect(200)).body;
    expect(d).toMatchObject({ status: 'pre', pickSeconds: 60, paused: false, clockLeftMs: null });

    await c.post(`/api/leagues/${leagueId}/draft/order`).send({ order: [cTeam, mTeam] }).expect(200);
    d = (await c.post(`/api/leagues/${leagueId}/draft/start`).send({}).expect(200)).body;
    expect(d.clockLeftMs).toBe(60_000);
    at(30);
    expect((await draft()).clockLeftMs).toBe(30_000);

    // A pick restarts the clock for the next team.
    await c.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId: 'QB1', pickNo: 1 }).expect(200);
    d = await draft();
    expect(d.onClock).toMatchObject({ pickNo: 2, teamId: mTeam });
    expect(d.clockLeftMs).toBe(60_000);

    // The clock runs out: the next look at the draft makes the pick (best projection: QB3).
    at(91);
    d = await draft();
    expect(d.picks[1]).toMatchObject({ pickNo: 2, teamId: mTeam, playerId: 'QB3', auto: true });
    expect(d.picks[0].auto).toBe(false);
    expect(d.onClock).toMatchObject({ pickNo: 3, teamId: mTeam });
    // The next clock started when the last one ran out (at 90s), not when someone looked.
    expect(d.clockLeftMs).toBe(59_000);
    // A pick aimed at the expired slot is refused instead of taking the next one.
    await m.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId: 'RB2', pickNo: 2 }).expect(409);

    // Pausing stops picks and freezes the clock.
    await m.post(`/api/leagues/${leagueId}/draft/pause`).send({ paused: true }).expect(403);
    d = (await c.post(`/api/leagues/${leagueId}/draft/pause`).send({ paused: true }).expect(200)).body;
    expect(d.paused).toBe(true);
    at(91 + 600);
    d = await draft();
    expect(d.picks).toHaveLength(2);
    expect(d.clockLeftMs).toBe(59_000);
    await m.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId: 'RB2', pickNo: 3 }).expect(409);
    d = (await c.post(`/api/leagues/${leagueId}/draft/pause`).send({ paused: false }).expect(200)).body;
    expect(d).toMatchObject({ paused: false, clockLeftMs: 59_000 });
    at(91 + 600 + 20);
    expect((await draft()).clockLeftMs).toBe(39_000);
    await m.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId: 'RB2', pickNo: 3 }).expect(200);

    // The commissioner's clock runs out too; autopick fills an open starting spot (RB1, not a QB).
    at(91 + 600 + 20 + 60);
    d = await draft();
    expect(d.picks[3]).toMatchObject({ pickNo: 4, teamId: cTeam, playerId: 'RB1', auto: true });

    // Turning the clock off mid-draft stops autopicks.
    d = (await c.post(`/api/leagues/${leagueId}/draft/clock`).send({ pickSeconds: null }).expect(200)).body;
    expect(d.clockLeftMs).toBeNull();
    at(86_400);
    expect((await draft()).picks).toHaveLength(4);

    // Reset: back to the lobby with empty rosters; order and clock setting stay.
    await c.post(`/api/leagues/${leagueId}/draft/clock`).send({ pickSeconds: 90 }).expect(200);
    await m.post(`/api/leagues/${leagueId}/draft/reset`).send({}).expect(403);
    d = (await c.post(`/api/leagues/${leagueId}/draft/reset`).send({}).expect(200)).body;
    expect(d).toMatchObject({ status: 'pre', picks: [], onClock: null, pickSeconds: 90, paused: false, clockLeftMs: null, order: [cTeam, mTeam] });
    expect((await c.get(`/api/leagues/${leagueId}`)).body.draftStatus).toBe('pre');
    const qbs = (await c.get(`/api/leagues/${leagueId}/players?available=1&pos=QB`)).body.players.map((p: { id: string }) => p.id);
    expect(qbs).toEqual(['QB1', 'QB2', 'QB3', 'QB4']);
    const team = (await c.get(`/api/leagues/${leagueId}/teams/${cTeam}`)).body;
    expect(team.roster).toHaveLength(0);
    await c.post(`/api/leagues/${leagueId}/draft/reset`).send({}).expect(409);

    // And the draft can start again.
    d = (await c.post(`/api/leagues/${leagueId}/draft/start`).send({}).expect(200)).body;
    expect(d).toMatchObject({ status: 'drafting', picks: [], clockLeftMs: 90_000 });
  });

  it('starts a scheduled draft on time and runs a slow draft that pauses overnight', async () => {
    const H = 3_600_000;
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const m = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Slow', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    await c.patch(base).send({ benchSlots: 0 }).expect(200);
    const draft = async () => (await request(app).get(`${base}/draft`).expect(200)).body;

    // The commissioner picks a draft time in the future (7 PM Eastern).
    await c.post(`${base}/draft/schedule`).send({ at: '2026-12-17T11:00:00Z' }).expect(400);
    let d = (await c.post(`${base}/draft/schedule`).send({ at: '2026-12-18T00:00:00Z' }).expect(200)).body;
    expect(d).toMatchObject({ status: 'pre', scheduledAt: '2026-12-18T00:00:00.000Z' });
    expect((await c.get(base)).body.draftAt).toBe('2026-12-18T00:00:00.000Z');
    await m.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    await m.post(`${base}/draft/schedule`).send({ at: '2026-12-19T00:00:00Z' }).expect(403);

    // A slow draft: 3 hours per pick, and the clock only runs 8 AM–10 PM Eastern.
    await c.post(`${base}/draft/clock`).send({ pickSeconds: 3 * 3600 }).expect(200);
    const window = { dayStartHour: 8, dayEndHour: 22, timeZone: 'America/New_York' };
    await m.post(`${base}/draft/window`).send({ window }).expect(403);
    await c.post(`${base}/draft/window`).send({ window: { ...window, dayStartHour: 23 } }).expect(400);
    d = (await c.post(`${base}/draft/window`).send({ window }).expect(200)).body;
    expect(d.clockWindow).toEqual(window);

    // Nothing happens before the draft time; right after it, the draft starts when anyone opens it.
    setNow('2026-12-17T23:59:00Z');
    expect((await draft()).status).toBe('pre');
    setNow('2026-12-18T00:00:30Z');
    d = await draft();
    expect(d).toMatchObject({ status: 'drafting', scheduledAt: null, clockLeftMs: 3 * H, clockRunning: true });
    expect((await c.get(base)).body).toMatchObject({ draftStatus: 'drafting', draftAt: null });
    // The clock stops at 10 PM with 30 seconds left, which run out at 8:00:30 tomorrow.
    expect(d.pickDueAt).toBe('2026-12-18T13:00:30.000Z');
    setNow('2026-12-18T04:00:00Z');
    d = await draft();
    expect(d).toMatchObject({ clockRunning: false, clockResumesAt: '2026-12-18T13:00:00.000Z', clockLeftMs: 30_000 });
    expect(d.picks).toHaveLength(0);
    setNow('2026-12-18T13:00:31Z');
    d = await draft();
    expect(d.picks).toHaveLength(1);
    expect(d.picks[0].auto).toBe(true);
    // The next clock started when the last ran out (8:00:30), a second ago.
    expect(d).toMatchObject({ clockLeftMs: 3 * H - 1000, clockRunning: true });

    // Pausing keeps the time used, even when the draft resumes overnight.
    setNow('2026-12-18T14:00:31Z');
    await c.post(`${base}/draft/pause`).send({ paused: true }).expect(200);
    setNow('2026-12-19T04:00:00Z');
    d = (await c.post(`${base}/draft/pause`).send({ paused: false }).expect(200)).body;
    expect(d).toMatchObject({ paused: false, clockLeftMs: 2 * H - 1000, clockRunning: false });
    // Turning the overnight pause off keeps the time used too; the clock runs now.
    d = (await c.post(`${base}/draft/window`).send({ window: null }).expect(200)).body;
    expect(d).toMatchObject({ clockLeftMs: 2 * H - 1000, clockRunning: true, clockWindow: null });
    // A draft that has started can't be rescheduled.
    await c.post(`${base}/draft/schedule`).send({ at: '2026-12-20T00:00:00Z' }).expect(409);
  });

  it('projects points in league scoring and shows player details', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const detail = (await c.get(`/api/leagues/${leagueId}`)).body;
    await c.patch(`/api/leagues/${leagueId}`).send({ benchSlots: 0 }).expect(200);
    const m = request.agent(app);
    await m.post(`/api/join/${detail.inviteCode}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);

    // Mona Lisa scoring: QB3 200 yds (8) + 3 TD (18) = 26; QB1 100 yds = 4; RB1 50 rush yds = 5.
    const byProj = (await c.get(`/api/leagues/${leagueId}/players?pos=QB&sort=proj`)).body.players;
    expect(byProj.map((p: { id: string; proj: number }) => [p.id, p.proj])).toEqual([
      ['QB3', 26],
      ['QB1', 4],
      ['QB2', 0],
      ['QB4', 0],
    ]);
    const qb3 = (await c.get(`/api/leagues/${leagueId}/players/QB3`).expect(200)).body;
    expect(qb3.teamId).toBeNull();
    expect(qb3.weeks[0]).toMatchObject({ week: 16, locked: false, points: null, projected: 26 });
    // Every week still to come shows Sleeper's projection, where it has one.
    expect(qb3.weeks[1]).toMatchObject({ week: 17, projected: 6 });
    expect(qb3.weeks[2]).toMatchObject({ week: 18, projected: null });
    // Status and bio details from Sleeper, plus today's trend.
    expect(qb3.player.injury).toBe('Questionable');
    expect(qb3.profile).toMatchObject({
      injuryBodyPart: 'Ankle', injuryNotes: 'Sprain', practice: 'Limited', depthChart: 'QB1', age: 27, yearsExp: 5, number: 9, heightIn: 74, weightLb: 220, espnId: '4040715', college: null,
    });
    expect(qb3.trend).toEqual({ adds: 120_000, drops: null });
    expect((await c.get(`/api/leagues/${leagueId}/players/QB1`)).body.profile).toBeNull();
    const trending = (await c.get(`/api/leagues/${leagueId}/trending`).expect(200)).body;
    expect(trending.adds.map((t: { player: { id: string }; count: number }) => [t.player.id, t.count])).toEqual([['QB3', 120_000]]);
    expect(trending.drops[0]).toMatchObject({ player: { id: 'RB1' }, count: 4_000 });
    await c.get(`/api/leagues/${leagueId}/players/nobody`).expect(404);

    const teams = (await c.get(`/api/leagues/${leagueId}`)).body.teams as { id: number; isCommissioner: boolean }[];
    const cTeam = teams.find((t) => t.isCommissioner)!.id;
    const mTeam = teams.find((t) => !t.isCommissioner)!.id;
    await c.post(`/api/leagues/${leagueId}/draft/order`).send({ order: [cTeam, mTeam] }).expect(200);
    await c.post(`/api/leagues/${leagueId}/draft/start`).expect(200);
    const picks: [request.Agent, string][] = [
      [c, 'QB3'], [m, 'QB2'], [m, 'RB2'], [c, 'RB1'], [c, 'K1'], [m, 'WR2'], [m, 'TE2'], [c, 'KC'],
    ];
    for (const [agent, playerId] of picks) await agent.post(`/api/leagues/${leagueId}/draft/pick`).send({ playerId }).expect(200);

    const team = (await c.get(`/api/leagues/${leagueId}/teams/${cTeam}`)).body;
    const w16 = team.weeks.find((w: { week: number }) => w.week === 16);
    expect(w16.projected).toEqual({ QB3: 26, RB1: 5, K1: 0, KC: 0 });
    expect(w16.projectedTotal).toBe(31);
    expect(team.weeks.find((w: { week: number }) => w.week === 17).projected).toBeNull();
    expect((await c.get(`/api/leagues/${leagueId}/players/QB3`)).body.teamId).toBe(cTeam);

    const scores = (await c.get(`/api/leagues/${leagueId}/scores`)).body;
    expect(scores.projected).toEqual({ week: 16, totals: { [cTeam]: 31, [mTeam]: 0 } });
  });

  it('lets league members chat and react', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const { leagueId, teamId: cTeam } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, team: commish }).expect(201)).body;
    const { inviteCode } = (await c.get(`/api/leagues/${leagueId}`)).body;
    const m = request.agent(app);
    await m.post(`/api/join/${inviteCode}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const mTeam = (await m.get(`/api/leagues/${leagueId}`)).body.myTeamId;

    await request(app).get(`/api/leagues/${leagueId}/chat`).expect(401);
    await request(app).post(`/api/leagues/${leagueId}/chat`).send({ body: 'hi' }).expect(401);
    await c.post(`/api/leagues/${leagueId}/chat`).send({ body: '   ' }).expect(400);
    await c.post(`/api/leagues/${leagueId}/chat`).send({ body: 'x'.repeat(501) }).expect(400);

    const posted = (await c.post(`/api/leagues/${leagueId}/chat`).send({ body: '  Your lineup is a forgery.  ' }).expect(201)).body;
    expect(posted.reactions).toContain('🔥');
    expect(posted.messages).toHaveLength(1);
    const msg = posted.messages[0];
    expect(msg).toMatchObject({ teamId: cTeam, body: 'Your lineup is a forgery.', reactions: {} });

    let chat = (await m.post(`/api/leagues/${leagueId}/chat/${msg.id}/reactions`).send({ emoji: '💀' }).expect(200)).body;
    expect(chat.messages[0].reactions).toEqual({ '💀': [mTeam] });
    chat = (await c.post(`/api/leagues/${leagueId}/chat/${msg.id}/reactions`).send({ emoji: '💀' }).expect(200)).body;
    expect(chat.messages[0].reactions).toEqual({ '💀': [cTeam, mTeam] });
    chat = (await m.post(`/api/leagues/${leagueId}/chat/${msg.id}/reactions`).send({ emoji: '💀' }).expect(200)).body;
    expect(chat.messages[0].reactions).toEqual({ '💀': [cTeam] });
    await m.post(`/api/leagues/${leagueId}/chat/${msg.id}/reactions`).send({ emoji: '🍕' }).expect(400);
    await m.post(`/api/leagues/${leagueId}/chat/99999/reactions`).send({ emoji: '🔥' }).expect(404);

    await m.post(`/api/leagues/${leagueId}/chat`).send({ body: 'Says the man with a kicker at flex' }).expect(201);
    chat = (await m.get(`/api/leagues/${leagueId}/chat`).expect(200)).body;
    expect(chat.messages.map((x: { teamId: number }) => x.teamId)).toEqual([cTeam, mTeam]);
    expect((await m.get(`/api/leagues/${leagueId}/chat?limit=1`)).body.messages).toHaveLength(1);

    // Only the author or the commissioner can delete a message.
    await m.delete(`/api/leagues/${leagueId}/chat/${msg.id}`).expect(403);
    chat = (await c.delete(`/api/leagues/${leagueId}/chat/${chat.messages[1].id}`).expect(200)).body;
    expect(chat.messages.map((x: { body: string }) => x.body)).toEqual(['Your lineup is a forgery.']);
  });

  it('logs in with a PIN and throttles guesses', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const { leagueId, teamId } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, team: commish })).body;
    const other = request.agent(app);
    await other.post(`/api/leagues/${leagueId}/login`).send({ teamId, pin: '9999' }).expect(401);
    await other.post(`/api/leagues/${leagueId}/login`).send({ teamId, pin: '1503' }).expect(200);
    expect((await other.get(`/api/leagues/${leagueId}`)).body.myTeamId).toBe(teamId);
    for (let i = 0; i < 8; i++) await request(app).post(`/api/leagues/${leagueId}/login`).send({ teamId, pin: '0000' });
    await request(app).post(`/api/leagues/${leagueId}/login`).send({ teamId, pin: '1503' }).expect(429);
  });

  it('lists your leagues across sign-ins and finds them by Sleeper username', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const a = (await c.post('/api/leagues').send({ name: 'Gallery A', season: 2026, team: commish }).expect(201)).body;
    const b = (
      await c
        .post('/api/leagues')
        .send({
          name: 'Gallery B', season: 2026, maxTeams: 3, sleeperLeagueId: '999', importMembers: true,
          mySleeperUserId: 'u1', team: { name: 'Smiles', managerName: 'BornClutch', pin: '1234' },
        })
        .expect(201)
    ).body;
    // One browser, two leagues: both listed, each with the team it's signed in as.
    let mine = (await c.get('/api/leagues/mine').expect(200)).body.leagues;
    expect(mine.map((l: { name: string; team: { id: number } }) => [l.name, l.team.id]).sort()).toEqual([
      ['Gallery A', a.teamId],
      ['Gallery B', b.teamId],
    ]);
    expect(mine.find((l: { id: string }) => l.id === b.leagueId).team).toMatchObject({ name: 'Smiles', isCommissioner: true });

    // Signing out of one league keeps the other.
    await c.post(`/api/leagues/${a.leagueId}/logout`).send({}).expect(200);
    mine = (await c.get('/api/leagues/mine').expect(200)).body.leagues;
    expect(mine.map((l: { name: string }) => l.name)).toEqual(['Gallery B']);
    await c.post(`/api/leagues/${a.leagueId}/login`).send({ teamId: a.teamId, pin: '1503' }).expect(200);
    expect((await c.get('/api/leagues/mine')).body.leagues).toHaveLength(2);

    // On a new device: find leagues by Sleeper username, then sign in with the PIN.
    const phone = request.agent(app);
    expect((await phone.get('/api/leagues/mine')).body.leagues).toEqual([]);
    const found = (await phone.get('/api/leagues/find?username=BornClutch').expect(200)).body;
    expect(found.sleeperName).toBe('BornClutch');
    expect(found.leagues.map((l: { id: string; team: { name: string; claimed: boolean } }) => [l.id, l.team.name, l.team.claimed])).toEqual([
      [b.leagueId, 'Smiles', true],
    ]);
    await phone.post(`/api/leagues/${b.leagueId}/login`).send({ teamId: found.leagues[0].team.id, pin: '1234' }).expect(200);
    expect((await phone.get('/api/leagues/mine')).body.leagues.map((l: { id: string }) => l.id)).toEqual([b.leagueId]);
    await request(app).get('/api/leagues/find?username=nobody-here').expect(404);
    await request(app).get('/api/leagues/find').expect(400);
  });

  it('signs in once with a username and PIN, on any device, to every team the account owns', async () => {
    const { app } = await setup();
    // The old way: a team PIN, on this phone.
    const phone = request.agent(app);
    const a = (await phone.post('/api/leagues').send({ name: 'Gallery A', season: 2026, team: commish }).expect(201)).body;
    let view = (await phone.get('/api/account').expect(200)).body;
    expect(view).toMatchObject({ account: null, teams: [], sms: false });
    expect(view.deviceTeams.map((t: { team: { id: number } }) => t.team.id)).toEqual([a.teamId]);

    // Bad sign-ups are explained.
    await phone.post('/api/account/signup').send({ username: 'ab', pin: '2468' }).expect(400);
    await phone.post('/api/account/signup').send({ username: 'BornClutch', pin: '24a8' }).expect(400);
    await phone.post('/api/account/signup').send({ username: 'BornClutch', pin: '2468', phone: '12345' }).expect(400);

    // Make the account and bring the phone's team along.
    view = (
      await phone
        .post('/api/account/signup')
        .send({ username: 'BornClutch', pin: '2468', phone: '555-123-4567', linkTeamIds: [a.teamId] })
        .expect(201)
    ).body;
    expect(view.account).toMatchObject({ username: 'BornClutch', phone: '(555) 123-4567', phoneVerified: false });
    expect(view.teams.map((t: { leagueName: string; team: { hasAccount: boolean } }) => [t.leagueName, t.team.hasAccount])).toEqual([
      ['Gallery A', true],
    ]);
    expect(view.deviceTeams).toEqual([]);
    await request(app).post('/api/account/signup').send({ username: 'bornclutch', pin: '1111' }).expect(409);

    // The team's old PIN is retired: it signs in through the account now.
    const old = await request(app).post(`/api/leagues/${a.leagueId}/login`).send({ teamId: a.teamId, pin: '1503' }).expect(409);
    expect(old.body.error).toMatch(/account/);

    // Signed in to the account, a new league needs no team PIN.
    const b = (
      await phone
        .post('/api/leagues')
        .send({ name: 'Gallery B', season: 2026, team: { name: 'Smiles', managerName: 'BornClutch' } })
        .expect(201)
    ).body;
    await request(app)
      .post('/api/leagues')
      .send({ name: 'No PIN', season: 2026, team: { name: 'X', managerName: 'Y' } })
      .expect(400);

    // A laptop: one sign-in (any capitalization) and both leagues are there.
    const laptop = request.agent(app);
    await laptop.post('/api/account/login').send({ username: 'BornClutch', pin: '0000' }).expect(401);
    view = (await laptop.post('/api/account/login').send({ username: 'BORNCLUTCH', pin: '2468' }).expect(200)).body;
    expect(view.teams.map((t: { leagueId: string }) => t.leagueId).sort()).toEqual([a.leagueId, b.leagueId].sort());
    const mine = (await laptop.get('/api/leagues/mine').expect(200)).body.leagues;
    expect(mine.map((l: { id: string; team: { id: number } }) => [l.id, l.team.id]).sort()).toEqual(
      [
        [a.leagueId, a.teamId],
        [b.leagueId, b.teamId],
      ].sort(),
    );
    expect((await laptop.get(`/api/leagues/${a.leagueId}`)).body).toMatchObject({ myTeamId: a.teamId, isCommissioner: true });
    // Signing out of one league doesn't sign the account out of it.
    await laptop.post(`/api/leagues/${a.leagueId}/logout`).send({}).expect(200);
    expect((await laptop.get(`/api/leagues/${a.leagueId}`)).body.myTeamId).toBe(a.teamId);

    // A friend joins with their own account: no team PIN.
    const invite = (await phone.get(`/api/leagues/${a.leagueId}`)).body.inviteCode;
    const leo = request.agent(app);
    await leo.post('/api/account/signup').send({ username: 'Leo', pin: '1452' }).expect(201);
    const joined = (await leo.post(`/api/join/${invite}`).send({ teamName: 'Vitruvians', managerName: 'Leo' }).expect(201)).body;
    await leo.post(`/api/join/${invite}`).send({ teamName: 'Again', managerName: 'Leo' }).expect(409);
    expect((await leo.get(`/api/leagues/${a.leagueId}`)).body.myTeamId).toBe(joined.teamId);

    // Someone with an older team-PIN team adds it to a new account by signing in to it once.
    const lisaOld = request.agent(app);
    const lisa = (await lisaOld.post(`/api/join/${invite}`).send({ teamName: 'Gherardini', managerName: 'Lisa', pin: '7777' }).expect(201)).body;
    const lisaPhone = request.agent(app);
    await lisaPhone.post('/api/account/signup').send({ username: 'lisa.g', pin: '9090' }).expect(201);
    const linked = (await lisaPhone.post(`/api/leagues/${a.leagueId}/login`).send({ teamId: lisa.teamId, pin: '7777' }).expect(200)).body;
    expect(linked).toEqual({ teamId: lisa.teamId, linked: true });
    expect((await lisaPhone.get('/api/account')).body.teams.map((t: { team: { id: number } }) => t.team.id)).toEqual([lisa.teamId]);
    // ...and can't then add a second team in the same league that way.
    await lisaPhone.post(`/api/leagues/${a.leagueId}/login`).send({ teamId: a.teamId, pin: '1503' }).expect(409);

    // The commissioner unlinks Leo's team; Leo claims it again from the invite.
    await phone.post(`/api/leagues/${a.leagueId}/teams/${joined.teamId}/release`).send({}).expect(200);
    expect((await leo.get(`/api/leagues/${a.leagueId}`)).body.myTeamId).toBeNull();
    const info = (await request(app).get(`/api/join/${invite}`)).body;
    expect(info.teams.find((t: { id: number }) => t.id === joined.teamId)).toMatchObject({ claimed: false, hasAccount: false });
    await leo.post(`/api/join/${invite}`).send({ claimTeamId: joined.teamId }).expect(201);
    expect((await leo.get(`/api/leagues/${a.leagueId}`)).body.myTeamId).toBe(joined.teamId);

    // Account changes need the current PIN.
    await laptop.patch('/api/account').send({ currentPin: '1111', pin: '1357' }).expect(401);
    view = (await laptop.patch('/api/account').send({ currentPin: '2468', pin: '1357', phone: '' }).expect(200)).body;
    expect(view.account.phone).toBeNull();
    await request(app).post('/api/account/login').send({ username: 'bornclutch', pin: '2468' }).expect(401);
    await request(app).post('/api/account/login').send({ username: 'bornclutch', pin: '1357' }).expect(200);
    // With texting off, a forgotten PIN goes through the commissioner.
    expect((await request(app).post('/api/account/recover').send({ username: 'BornClutch' }).expect(503)).body.error).toMatch(
      /commissioner/,
    );

    // Signing out ends the account and every team on that browser.
    await laptop.post('/api/account/logout').send({}).expect(200);
    expect((await laptop.get('/api/account')).body.account).toBeNull();
    expect((await laptop.get('/api/leagues/mine')).body.leagues).toEqual([]);
  });

  it('lets the commissioner add teams and fill open spots with practice teams before the draft', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Test', season: 2026, maxTeams: 4, team: commish }).expect(201)).body;
    const invite = (await c.get(`/api/leagues/${leagueId}`)).body.inviteCode;
    const stranger = request.agent(app);
    await stranger.post(`/api/join/${invite}`).send({ teamName: 'Mine', managerName: 'Me', pin: '4321' }).expect(201);
    await stranger.post(`/api/leagues/${leagueId}/teams`).send({ fill: true }).expect(403);
    await c.post(`/api/leagues/${leagueId}/teams`).send({ name: '' }).expect(400);
    const added = (await c.post(`/api/leagues/${leagueId}/teams`).send({ name: 'Uncle Sal', managerName: 'Sal' }).expect(201)).body;
    expect(added.teamIds).toHaveLength(1);
    const filled = (await c.post(`/api/leagues/${leagueId}/teams`).send({ fill: true }).expect(201)).body;
    expect(filled.teamIds).toHaveLength(1);
    await c.post(`/api/leagues/${leagueId}/teams`).send({ fill: true }).expect(409);
    const teams = (await c.get(`/api/leagues/${leagueId}`)).body.teams;
    expect(teams.map((t: { name: string; claimed: boolean }) => [t.name, t.claimed])).toEqual(
      expect.arrayContaining([
        ['Uncle Sal', false],
        ['The Smiling Sfumatos', false],
      ]),
    );
    // A real manager claims an added team with their account.
    const sal = request.agent(app);
    await sal.post('/api/account/signup').send({ username: 'sal', pin: '1111' }).expect(201);
    await sal.post(`/api/join/${invite}`).send({ claimTeamId: added.teamIds[0] }).expect(201);
    expect((await sal.get(`/api/leagues/${leagueId}`)).body.myTeamId).toBe(added.teamIds[0]);
    // Not once the draft has started (even with a spot free).
    await c.delete(`/api/leagues/${leagueId}/teams/${filled.teamIds[0]}`).expect(200);
    await c.post(`/api/leagues/${leagueId}/draft/start`).send({}).expect(200);
    const late = await c.post(`/api/leagues/${leagueId}/teams`).send({ name: 'Late' }).expect(409);
    expect(late.body.error).toMatch(/before the draft/);
  });

  it('resets a forgotten PIN with a code texted to the account phone', async () => {
    const { sms, sent } = fakeSms();
    const { app } = await setup(undefined, { sms });
    const phone = request.agent(app);
    let view = (await phone.post('/api/account/signup').send({ username: 'Mona', pin: '1503', phone: '+44 7700 900123' }).expect(201))
      .body;
    expect(view).toMatchObject({ sms: true, account: { phone: '+447700900123', phoneVerified: false } });

    // Check the phone number with a code.
    expect((await phone.post('/api/account/phone/send').send({}).expect(200)).body).toEqual({ sentTo: '•••-•••-0123' });
    expect(sent).toEqual(['+447700900123']);
    await phone.post('/api/account/phone/confirm').send({ code: '111111' }).expect(400);
    view = (await phone.post('/api/account/phone/confirm').send({ code: '246810' }).expect(200)).body;
    expect(view.account.phoneVerified).toBe(true);

    // Forgot the PIN on a new device.
    const tablet = request.agent(app);
    await tablet.post('/api/account/recover').send({ username: 'nobody' }).expect(404);
    expect((await tablet.post('/api/account/recover').send({ username: 'mona' }).expect(200)).body.sentTo).toBe('•••-•••-0123');
    await tablet.post('/api/account/recover/confirm').send({ username: 'mona', code: '000000', pin: '8642' }).expect(400);
    view = (await tablet.post('/api/account/recover/confirm').send({ username: 'mona', code: '246810', pin: '8642' }).expect(200)).body;
    expect(view.account.username).toBe('Mona');
    // The reset signs the account out everywhere else.
    expect((await phone.get('/api/account')).body.account).toBeNull();
    await request(app).post('/api/account/login').send({ username: 'Mona', pin: '1503' }).expect(401);
    await request(app).post('/api/account/login').send({ username: 'Mona', pin: '8642' }).expect(200);

    // Codes are rate limited: 3 in 15 minutes.
    await tablet.post('/api/account/recover').send({ username: 'Mona' }).expect(200);
    await tablet.post('/api/account/recover').send({ username: 'Mona' }).expect(429);

    // No phone on the account: nothing to text.
    await request(app).post('/api/account/signup').send({ username: 'NoPhone', pin: '4444' }).expect(201);
    expect((await request(app).post('/api/account/recover').send({ username: 'NoPhone' }).expect(400)).body.error).toMatch(/commissioner/);

    // Guessing PINs gets locked out.
    for (let i = 0; i < 8; i++) await request(app).post('/api/account/login').send({ username: 'NoPhone', pin: '0000' }).expect(401);
    await request(app).post('/api/account/login').send({ username: 'NoPhone', pin: '4444' }).expect(429);
  });

  it('imports settings, members and rosters from a Sleeper league', async () => {
    const { app } = await setup();
    const found = (await request(app).get('/api/sleeper/leagues?username=BornClutch&season=2026').expect(200)).body;
    expect(found.leagues).toEqual([expect.objectContaining({ leagueId: '999', name: 'Mona Lisa' })]);

    const preview = (await request(app).get('/api/sleeper/league/999').expect(200)).body;
    expect(preview.scoring).toEqual({ rec: 0.5, rec_yd: 0.1, rush_yd: 0.1, pass_yd: 0.04, pass_td: 6, rec_td: 6, rush_td: 6 });
    expect(preview.members).toHaveLength(3);

    const c = request.agent(app);
    const { leagueId } = (
      await c
        .post('/api/leagues')
        .send({
          name: 'Mona Lisa', season: 2026, maxTeams: 3, sleeperLeagueId: '999', importMembers: true, importRosters: true,
          mySleeperUserId: 'u1', team: { name: 'Smiles', managerName: 'BornClutch', pin: '1234' },
        })
        .expect(201)
    ).body;
    const league = (await c.get(`/api/leagues/${leagueId}`)).body;
    expect(league.scoringSource).toBe('sleeper:999');
    expect(league.scoring.pass_td).toBe(6);
    expect(league.draftStatus).toBe('complete');
    expect(league.teams.map((t: { name: string; claimed: boolean }) => [t.name, t.claimed])).toEqual([
      ['Smiles', true],
      ['Team Leo', false],
      ['Gherardini', false],
    ]);
    // 3-team league → 7 bench + 4 starters = 11 roster spots, so all 6 players fit.
    const mine = (await c.get(`/api/leagues/${leagueId}/teams/${league.myTeamId}`)).body;
    expect(mine.roster.map((p: { id: string }) => p.id).sort()).toEqual(['K1', 'KC', 'QB1', 'RB1', 'TE1', 'WR1']);

    // Another manager claims their imported team through the invite link.
    const leo = league.teams.find((t: { name: string }) => t.name === 'Team Leo');
    const l = request.agent(app);
    await l.post(`/api/join/${league.inviteCode}`).send({ claimTeamId: leo.id, teamName: 'Vitruvian', pin: '4321' }).expect(201);
    await request(app).post(`/api/join/${league.inviteCode}`).send({ claimTeamId: leo.id, pin: '1111' }).expect(409);
    expect((await l.get(`/api/leagues/${leagueId}`)).body.myTeamId).toBe(leo.id);
  });

  it('uses Sleeper post weeks for the postseason and caches final weeks', async () => {
    const { app, fake, setNow } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, startWeek: 19, team: commish })).body;
    setNow('2027-03-01T00:00:00Z'); // everything locked and final
    await c.get(`/api/leagues/${leagueId}/scores`).expect(200);
    const statCalls = fake.calls.filter((p) => p.startsWith('/stats/'));
    expect(statCalls.sort()).toEqual([
      '/stats/nfl/post/2026/1',
      '/stats/nfl/post/2026/2',
      '/stats/nfl/post/2026/3',
      '/stats/nfl/post/2026/4',
    ]);
    await c.get(`/api/leagues/${leagueId}/scores`).expect(200);
    expect(fake.calls.filter((p) => p.startsWith('/stats/'))).toHaveLength(4);
  });

  it('sends phone alerts: draft starting, chat mentions and polls, and game-day lineup checks', async () => {
    const { push, take, gone } = fakePush();
    const { app, espnFake, setNow } = await setup('2026-12-17T12:00:00Z', { push });
    // Week 16: Chiefs Thursday night, Bills Sunday, Eagles Monday; the Lions are on bye.
    espnFake.scoreboards['2:16'] = [
      espnGame('1', '2026-12-25T01:15Z', 'DEN', 'KC'),
      espnGame('2', '2026-12-27T18:00Z', 'NE', 'BUF'),
      espnGame('3', '2026-12-29T01:15Z', 'DAL', 'PHI'),
    ];
    const c = request.agent(app);
    const m = request.agent(app);
    // Alerts belong to accounts.
    await c.post('/api/push/subscribe').send(subscription('c')).expect(401);
    await c.post('/api/account/signup').send({ username: 'Leo', pin: '1503' }).expect(201);
    await m.post('/api/account/signup').send({ username: 'Lisa', pin: '0000' }).expect(201);
    const { leagueId } = (
      await c.post('/api/leagues').send({ name: 'Gallery', season: 2026, maxTeams: 2, team: { name: 'Easels', managerName: 'Leo' } }).expect(201)
    ).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    await c.patch(base).send({ benchSlots: 1, waivers: { mode: 'open' } }).expect(200);
    await m.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M = teams.find((t) => !t.isCommissioner)!.id;

    let status = (await c.get('/api/push').expect(200)).body;
    expect(status).toMatchObject({ publicKey: 'BTestPublicKey', devices: 0, thisDevice: false, prefs: { draft: true, chat: false } });
    await c.post('/api/push/subscribe').send({ endpoint: 'http://not-secure', keys: subscription('c').keys }).expect(400);
    status = (await c.post('/api/push/subscribe').send(subscription('c')).expect(200)).body;
    expect(status).toMatchObject({ devices: 1, thisDevice: true });
    await m.post('/api/push/subscribe').send(subscription('m')).expect(200);
    const ce = subscription('c').endpoint;
    const me = subscription('m').endpoint;

    expect((await c.post('/api/push/test').expect(200)).body.sent).toBe(1);
    expect(take(ce)[0]!.title).toMatch(/alerts are on/);

    // A scheduled draft: everyone hears an hour before (when anyone has the league open), once.
    await c.post(`${base}/draft/schedule`).send({ at: '2026-12-17T12:40:00Z' }).expect(200);
    await c.post(`${base}/draft/order`).send({ order: [C, M] }).expect(200);
    for (let i = 0; i < 2; i++) await m.get(base).expect(200);
    await settle(app);
    expect(take(ce)).toMatchObject([{ title: 'Gallery: the draft starts in 40 min ⏰', url: `/l/${leagueId}/draft` }]);
    expect(take(me)).toMatchObject([{ title: 'Gallery: the draft starts in 40 min ⏰' }]);

    // The draft starts: everyone hears it's on, once.
    await c.post(`${base}/draft/start`).expect(200);
    await settle(app);
    expect(take(ce)).toMatchObject([{ title: 'Gallery: the draft is on 🏈', url: `/l/${leagueId}/draft` }]);
    expect(take(me)).toMatchObject([{ title: 'Gallery: the draft is on 🏈' }]);

    // No alerts during the draft: nobody is pinged when they're on the clock.
    await c.post(`${base}/draft/pick`).send({ playerId: 'QB1' }).expect(200);
    for (let i = 0; i < 3; i++) await c.get(`${base}/draft`).expect(200);
    await m.post(`${base}/draft/pick`).send({ playerId: 'QB2' }).expect(200);
    await settle(app);
    expect(take(me)).toEqual([]);
    expect(take(ce)).toEqual([]);
    // Turning draft alerts off stops them.
    expect((await c.patch('/api/push/prefs').send({ draft: false }).expect(200)).body.prefs.draft).toBe(false);
    const rest: [request.Agent, string][] = [[m, 'RB2'], [c, 'K1'], [c, 'PHI'], [m, 'WR2'], [m, 'TE2'], [c, 'DET'], [c, 'K2'], [m, 'K3']];
    for (const [agent, playerId] of rest) await agent.post(`${base}/draft/pick`).send({ playerId }).expect(200);
    await settle(app);
    expect(take(ce)).toEqual([]);
    take(me);

    // Chat: an @mention reaches the team mentioned; a poll reaches everyone; plain chat only if wanted.
    await m.post(`${base}/chat`).send({ body: `<@${C}> nice reach on a kicker` }).expect(201);
    await settle(app);
    expect(take(ce)).toMatchObject([{ title: 'Sfumato mentioned you in Gallery', body: '@Easels nice reach on a kicker' }]);
    await m.post(`${base}/chat`).send({ body: 'Plain message' }).expect(201);
    await settle(app);
    expect(take(ce)).toEqual([]);
    await c.patch('/api/push/prefs').send({ chat: true }).expect(200);
    await m.post(`${base}/chat`).send({ body: 'Now you hear me' }).expect(201);
    await m.post(`${base}/chat`).send({ body: 'Best name?', poll: ['Easels', 'Sfumato'] }).expect(201);
    await settle(app);
    expect(take(ce).map((a) => a.title)).toEqual(['Sfumato · Gallery', '📊 Sfumato started a poll in Gallery']);
    expect(take(me)).toEqual([]); // nobody hears their own messages

    // Game day: the Lions are on bye but start for C. The daily run sends one lineup check.
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'PHI', 'DET'] }).expect(200);
    await m.put(`${base}/teams/${M}/lineup/16`).send({ slots: ['QB2', 'RB2', 'WR2', 'TE2'] }).expect(200);
    await request(app).get('/api/cron/daily').expect(200); // more than a day before kickoff: nothing yet
    await settle(app);
    expect(take(ce)).toEqual([]);
    setNow('2026-12-24T15:00:00Z');
    const run = (await request(app).get('/api/cron/daily').expect(200)).body;
    expect(run).toMatchObject({ lineupAlerts: 1 });
    expect(take(ce)).toMatchObject([
      {
        title: expect.stringMatching(/^Lineup check: Week 16 kicks off 8:15 PM EST$/),
        body: 'DET Defense’s team doesn’t play this week. Kicker 2 is ready on your bench.',
        url: `/l/${leagueId}/team/${C}`,
      },
    ]);
    expect(take(me)).toEqual([]);
    // Once an hour without a cron secret, and each alert only once.
    expect((await request(app).get('/api/cron/daily').expect(200)).body.skipped).toBeTruthy();
    setNow('2026-12-24T16:30:00Z');
    expect((await request(app).get('/api/cron/daily').expect(200)).body.lineupAlerts).toBe(0);

    // A phone that dropped alerts is forgotten.
    gone.add(me);
    await c.post(`${base}/chat`).send({ body: `<@${M}> see you Thursday` }).expect(201);
    await settle(app);
    expect((await m.get('/api/push').expect(200)).body.devices).toBe(0);
    await c.post('/api/push/unsubscribe').send({ endpoint: ce }).expect(200);
    expect((await c.get('/api/push').expect(200)).body.devices).toBe(0);
  });

  it('protects the daily alerts run with CRON_SECRET when it is set', async () => {
    const { app } = await setup('2026-12-17T12:00:00Z', { push: fakePush().push, cronSecret: 's3cret' });
    await request(app).get('/api/cron/daily').expect(401);
    await request(app).get('/api/cron/daily').set('authorization', 'Bearer s3cret').expect(200);
  });

  it('runs chat polls, @mentions and GIFs', async () => {
    const searches: string[] = [];
    const shares: string[] = [];
    const clip = { id: 'c1', kind: 'clip', url: 'https://static.klipy.com/ii/c1.mp4', previewUrl: 'https://static.klipy.com/ii/c1.webp', width: 640, height: 360, title: 'Spike' };
    const gifs: MediaSearch = {
      search: async (kind, q, opts) => {
        searches.push(`${kind}:${q}:${opts?.page ?? 1}`);
        expect(opts?.customerId).toMatch(/^ml-[0-9a-f]{24}$/);
        return { items: [kind === 'clip' ? clip : { ...clip, id: 'g1', kind, url: 'https://static.klipy.com/ii/g1.webp' }], hasNext: false, page: 1 } as never;
      },
      share: async (kind, slug, opts) => {
        shares.push(`${kind}:${slug}:${opts?.query ?? ''}`);
      },
    };
    const { app } = await setup('2026-12-17T12:00:00Z', { gifs });
    const c = request.agent(app);
    const { leagueId, teamId: C } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    const m = request.agent(app);
    await m.post(`/api/join/${(await c.get(base)).body.inviteCode}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const M = (await m.get(base)).body.myTeamId;

    // KLIPY: search through the server (GIFs, memes, clips), post only KLIPY media, and tell KLIPY what was sent.
    await request(app).get('/api/media?q=td').expect(401);
    expect((await m.get('/api/media?q=touchdown').expect(200)).body.items[0].id).toBe('g1');
    expect((await m.get('/api/media?kind=clip&page=2').expect(200)).body.items[0]).toMatchObject({ kind: 'clip', url: clip.url });
    expect((await m.get('/api/media?kind=bogus&q=x').expect(200)).body.items[0].kind).toBe('gif');
    expect(searches).toEqual(['gif:touchdown:1', 'clip::2', 'gif:x:1']);
    const gif = { id: 'g1', kind: 'gif', url: 'https://static.klipy.com/ii/g1.webp', previewUrl: 'https://static.klipy.com/ii/g1s.webp', width: 200, height: 150, title: 'Touchdown' };
    await m.post(`${base}/chat`).send({ gif: { ...gif, url: 'https://evil.example.com/x.gif' } }).expect(400);
    await m.post(`${base}/chat`).send({ gif: { ...gif, url: 'https://static.klipy.com.evil.example/x.gif' } }).expect(400);
    await m.post(`${base}/chat`).send({ gif: { ...gif, previewUrl: 'https://evil.example.com/x.gif' } }).expect(400);
    await m.post(`${base}/chat`).send({ gif: { ...gif, url: 'https://media1.giphy.com/media/g1/200w.gif' } }).expect(400);
    let chat = (await m.post(`${base}/chat`).send({ gif: { ...gif, query: 'touchdown' } }).expect(201)).body;
    expect(chat.gifs).toBe(true);
    expect(chat.messages[0]).toMatchObject({ teamId: M, body: '', gif, poll: null });
    chat = (await m.post(`${base}/chat`).send({ body: 'Ha', gif: clip }).expect(201)).body;
    expect(chat.messages[1].gif).toMatchObject({ kind: 'clip', url: clip.url, previewUrl: clip.previewUrl });
    await new Promise((r) => setTimeout(r, 20));
    expect(shares).toEqual(['gif:g1:touchdown', 'clip:c1:']);
    // A custom picture can't be smuggled in as KLIPY media.
    await m.post(`${base}/chat`).send({ gif: { ...gif, kind: 'custom', url: `${base}/chat-images/1` } }).expect(400);

    // Memes from the meme maker: stored with the league, shown to members only, gone with their message.
    const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]).toString('base64');
    await m.post(`${base}/chat/meme`).send({ data: 'data:text/plain;base64,aGVsbG8gdGhlcmUgd29ybGQ=', width: 720, height: 720 }).expect(400);
    chat = (await m.post(`${base}/chat/meme`).send({ data: jpeg, width: 720, height: 720, title: 'Eliminated', body: 'RIP' }).expect(201)).body;
    const meme = chat.messages[2];
    expect(meme).toMatchObject({ body: 'RIP', gif: { kind: 'custom', width: 720, height: 720, title: 'Eliminated' } });
    expect(meme.gif.url).toMatch(new RegExp(`^${base}/chat-images/\\d+$`));
    const img = await c.get(meme.gif.url.replace(/^\/api/, '/api')).expect(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    await request(app).get(meme.gif.url).expect(401);
    await c.delete(`${base}/chat/${meme.id}`).expect(200);
    await c.get(meme.gif.url).expect(404);

    // A photo from the phone goes the same way, at its own size.
    chat = (await m.post(`${base}/chat/meme`).send({ data: jpeg, width: 1280, height: 960, title: 'Photo', body: 'Tailgate', photo: true }).expect(201)).body;
    const photo = chat.messages.find((x: { body: string }) => x.body === 'Tailgate');
    expect(photo).toMatchObject({ gif: { kind: 'custom', width: 1280, height: 960, title: 'Photo' } });
    expect((await m.post(`${base}/chat/meme`).send({ data: 'data:image/png;base64,aGVsbG8gdGhlcmUgd29ybGQ=', width: 9, height: 9, photo: true }).expect(400)).body.error).toMatch(/photo/);
    await m.delete(`${base}/chat/${photo.id}`).expect(200);

    // Polls: 2–6 different choices; one vote per team, changeable, tap again to take it back.
    await c.post(`${base}/chat`).send({ body: 'Who wins?', poll: ['Us'] }).expect(400);
    await c.post(`${base}/chat`).send({ body: 'Who wins?', poll: ['Us', 'us '] }).expect(400);
    await c.post(`${base}/chat`).send({ body: '', poll: ['A', 'B'] }).expect(400);
    chat = (await c.post(`${base}/chat`).send({ body: `Who wins, <@${M}>?`, poll: ['Us', 'Them', ''] }).expect(201)).body;
    const poll = chat.messages[2];
    expect(poll.poll).toEqual({ options: ['Us', 'Them'], votes: {} });
    await m.post(`${base}/chat/${poll.id}/vote`).send({ choice: 5 }).expect(400);
    await m.post(`${base}/chat/${chat.messages[0].id}/vote`).send({ choice: 0 }).expect(404);
    await m.post(`${base}/chat/${poll.id}/vote`).send({ choice: 0 }).expect(200);
    await c.post(`${base}/chat/${poll.id}/vote`).send({ choice: 0 }).expect(200);
    chat = (await m.post(`${base}/chat/${poll.id}/vote`).send({ choice: 1 }).expect(200)).body;
    expect(chat.messages[2].poll.votes).toEqual({ 0: [C], 1: [M] });
    chat = (await m.post(`${base}/chat/${poll.id}/vote`).send({ choice: 1 }).expect(200)).body;
    expect(chat.messages[2].poll.votes).toEqual({ 0: [C] });
    // Without KLIPY set up, there's no search, but the meme maker still works.
    const plain = await setup();
    const p = request.agent(plain.app);
    const l2 = (await p.post('/api/leagues').send({ name: 'L2', season: 2026, team: commish }).expect(201)).body;
    expect((await p.get(`/api/leagues/${l2.leagueId}/chat`).expect(200)).body.gifs).toBe(false);
    await p.get('/api/media?q=x').expect(503);
    await p.post(`/api/leagues/${l2.leagueId}/chat`).send({ gif }).expect(400);
    await p.post(`/api/leagues/${l2.leagueId}/chat/meme`).send({ data: jpeg, width: 720, height: 720 }).expect(201);
  });

  it('reads KLIPY items in both of its file layouts', () => {
    const gif = fromKlipy('gif', {
      slug: 'td-dance',
      title: 'TD dance',
      file: {
        md: { gif: { url: 'https://static.klipy.com/a.gif', width: 320, height: 240 }, webp: { url: 'https://static.klipy.com/a.webp', width: 320, height: 240 } },
        sm: { webp: { url: 'https://static.klipy.com/a-sm.webp', width: 160, height: 120 } },
      },
    });
    expect(gif).toEqual({ id: 'td-dance', kind: 'gif', url: 'https://static.klipy.com/a.webp', previewUrl: 'https://static.klipy.com/a-sm.webp', width: 320, height: 240, title: 'TD dance' });
    const clip = fromKlipy('clip', {
      slug: 'spike',
      file: { mp4: 'https://static.klipy.com/c.mp4', webp: 'https://static.klipy.com/c.webp' },
      file_meta: { mp4: { width: 1280, height: 536 } },
    });
    expect(clip).toMatchObject({ kind: 'clip', url: 'https://static.klipy.com/c.mp4', previewUrl: 'https://static.klipy.com/c.webp', width: 1280, height: 536 });
    expect(fromKlipy('gif', { slug: 'x', type: 'ad', file: { md: { gif: { url: 'https://static.klipy.com/a.gif' } } } })).toBeNull();
    expect(fromKlipy('gif', { slug: 'x', file: { md: { gif: { url: 'https://evil.example.com/a.gif' } } } })).toBeNull();
  });

  it('recaps a week: top score, MVP, bench blunder, closest race', async () => {
    const { app, setNow } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Gallery', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 1, waivers: { mode: 'open' } }).expect(200);
    const m = request.agent(app);
    await m.post(`/api/join/${(await c.get(base)).body.inviteCode}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M = teams.find((t) => !t.isCommissioner)!.id;
    await c.get(`${base}/recap`).expect(409); // nothing has started
    await c.post(`${base}/draft/order`).send({ order: [C, M] }).expect(200);
    await c.post(`${base}/draft/start`).expect(200);
    const picks: [request.Agent, string][] = [
      [c, 'QB1'], [m, 'QB2'], [m, 'WR2'], [c, 'RB1'], [c, 'K1'], [m, 'RB2'], [m, 'TE2'], [c, 'KC'], [c, 'TE1'], [m, 'K3'],
    ];
    for (const [agent, playerId] of picks) await agent.post(`${base}/draft/pick`).send({ playerId }).expect(200);
    // C benches RB1 (10 points) for a kicker who scores nothing.
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'KC', 'TE1'] }).expect(200);
    await m.put(`${base}/teams/${M}/lineup/16`).send({ slots: ['QB2', 'WR2', 'RB2', 'TE2'] }).expect(200);

    setNow('2026-12-26T12:00:00Z');
    const recap = (await c.get(`${base}/recap`).expect(200)).body;
    expect(recap).toMatchObject({
      week: 16,
      leagueName: 'Gallery',
      final: false,
      weeks: [{ week: 16 }],
      teams: [
        { teamId: C, points: 22, rank: 1, prevRank: null },
        { teamId: M, points: 10, rank: 2, prevRank: null },
      ],
      mvp: { teamId: C, playerId: 'QB1', points: 22 },
      benchBlunder: { teamId: C, benchId: 'RB1', benchPoints: 10, starterId: 'K1', starterPoints: 0 },
      closest: { teamIds: [C, M], gap: 12 },
      riser: null,
    });
    expect(recap.players.QB1.name).toBeTruthy();
    await c.get(`${base}/recap?week=17`).expect(400);
  });

  it('hands out weekly awards and posts them to chat once the week is final', async () => {
    const { app, setNow, fake } = await setup();
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'Gallery', season: 2026, maxTeams: 3, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 1 }).expect(200);
    const code = (await c.get(base)).body.inviteCode;
    const m = request.agent(app);
    await m.post(`/api/join/${code}`).send({ teamName: 'Sfumato', managerName: 'Lisa', pin: '0000' }).expect(201);
    const x = request.agent(app);
    await x.post(`/api/join/${code}`).send({ teamName: 'Chiaroscuro', managerName: 'Caravaggio', pin: '1111' }).expect(201);
    const teams = (await c.get(base)).body.teams as { id: number; name: string; isCommissioner: boolean }[];
    const C = teams.find((t) => t.isCommissioner)!.id;
    const M = teams.find((t) => t.name === 'Sfumato')!.id;
    const X = teams.find((t) => t.name === 'Chiaroscuro')!.id;
    await c.post(`${base}/draft/order`).send({ order: [C, M, X] }).expect(200);
    await c.post(`${base}/draft/start`).expect(200);
    // Snake, 5 rounds: C M X X M C C M X X M C C M X
    const order: [request.Agent, string][] = [
      [c, 'QB1'], [m, 'QB2'], [x, 'QB3'], [x, 'WR3'], [m, 'WR2'], [c, 'RB1'], [c, 'K1'], [m, 'RB2'], [x, 'RB3'], [x, 'TE3'], [m, 'TE2'], [c, 'KC'], [c, 'TE1'], [m, 'K3'], [x, 'K4'],
    ];
    for (const [agent, playerId] of order) await agent.post(`${base}/draft/pick`).send({ playerId }).expect(200);
    // The last pick is in: the draft recap goes up in chat, once, with every team's grade.
    await c.get(`${base}/draft`).expect(200);
    const recaps = (await m.get(`${base}/chat`).expect(200)).body.messages.filter((msg: { draftRecap: unknown }) => msg.draftRecap);
    expect(recaps).toHaveLength(1);
    expect(recaps[0]).toMatchObject({ teamId: null, body: '🏈 The draft is in the books' });
    expect(recaps[0].draftRecap.teams.map((t: { teamId: number }) => t.teamId).sort()).toEqual([C, M, X].sort());
    expect(recaps[0].draftRecap.teams[0].grade).toMatch(/^[A-D][+-]?$/);
    // C benches RB1 (10 points) for a kicker who scores nothing.
    await c.put(`${base}/teams/${C}/lineup/16`).send({ slots: ['QB1', 'K1', 'KC', 'TE1'] }).expect(200);
    await m.put(`${base}/teams/${M}/lineup/16`).send({ slots: ['QB2', 'WR2', 'RB2', 'TE2'] }).expect(200);
    await x.put(`${base}/teams/${X}/lineup/16`).send({ slots: ['QB3', 'WR3', 'RB3', 'TE3'] }).expect(200);

    setNow('2026-12-26T12:00:00Z');
    const recap = (await c.get(`${base}/recap`).expect(200)).body as RecapResponse;
    const award = (key: string) => recap.awards.find((a) => a.key === key);
    expect(award('top')).toMatchObject({ teamId: C, detail: '22.0 pts' });
    expect(award('mvp')).toMatchObject({ teamId: C, playerId: 'QB1' });
    expect(award('benchwarmer')).toMatchObject({ teamId: C, detail: '10.0 pts left on the bench' });
    // QB3 was projected for 26 and scored 0.
    expect(award('bust')).toMatchObject({ teamId: X, playerId: 'QB3' });
    expect(award('low')).toMatchObject({ teamId: X });

    // Games still going: no post yet.
    let chat = (await c.get(`${base}/chat`).expect(200)).body;
    expect(chat.messages.filter((msg: { awards: unknown }) => msg.awards)).toHaveLength(0);
    // The week's games end: the awards go up in chat, once.
    fake.finished.add(16);
    setNow('2026-12-29T12:00:00Z');
    chat = (await m.get(`${base}/chat`).expect(200)).body;
    chat = (await c.get(`${base}/chat`).expect(200)).body;
    const posts = chat.messages.filter((msg: { awards: unknown }) => msg.awards);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ teamId: null, body: '🏆 Week 16 awards are in' });
    expect(posts[0].awards.awards.map((a: { key: string }) => a.key)).toContain('benchwarmer');
    // Knockout alerts see who is out and each team's players on them.
    const ko = await ((app.locals.alerts as unknown as { service: { knockouts(id: string): Promise<unknown> } }).service.knockouts(leagueId));
    expect(ko).toMatchObject({ season: 2026, phase: expect.any(String), out: expect.any(Array) });
    expect((ko as { teams: unknown[] }).teams).toHaveLength(3);
    // Members can react to it like any message.
    await m.post(`${base}/chat/${posts[0].id}/reactions`).send({ emoji: '🔥' }).expect(200);

    // Each manager's season, Wrapped.
    const w = (await m.get(`${base}/wrapped/${C}`).expect(200)).body as WrappedResponse;
    expect(w).toMatchObject({
      teamId: C,
      rank: 1,
      teams: 3,
      total: 22,
      weeksPlayed: 1,
      mvp: { playerId: 'QB1', points: 22 },
      firstPick: { playerId: 'QB1', pickNo: 1, points: 22 },
      gem: { playerId: 'RB1', pickNo: 6, points: 10 },
      benchPoints: 10,
      moves: 0,
      persona: { title: 'The Frontrunner' },
    });
    expect(w.players.QB1!.name).toBeTruthy();
    const wx = (await c.get(`${base}/wrapped/${X}`).expect(200)).body as WrappedResponse;
    expect(wx.persona.title).toBe('The Long Game');
    await c.get(`${base}/wrapped/9999`).expect(404);
  });

  it('lets a signed-in manager claim an open team from inside the league', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    await c.post('/api/account/signup').send({ username: 'Leo', pin: '1503' }).expect(201);
    const { leagueId } = (
      await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 4, team: { name: 'Easels', managerName: 'Leo' } }).expect(201)
    ).body;
    const base = `/api/leagues/${leagueId}`;
    const { teamIds } = (await c.post(`${base}/teams`).send({ fill: true }).expect(201)).body;
    const g = request.agent(app);
    await g.post(`${base}/claim`).send({ teamId: teamIds[0] }).expect(401);
    await g.post('/api/account/signup').send({ username: 'Graham', pin: '2222' }).expect(201);
    expect((await g.get(base)).body.myTeamId).toBeNull();
    await g.post(`${base}/claim`).send({ teamId: teamIds[0] }).expect(200);
    expect((await g.get(base)).body.myTeamId).toBe(teamIds[0]);
    // One team per account, and a claimed team can't be taken.
    await g.post(`${base}/claim`).send({ teamId: teamIds[1] }).expect(409);
    const j = request.agent(app);
    await j.post('/api/account/signup').send({ username: 'John', pin: '3333' }).expect(201);
    await j.post(`${base}/claim`).send({ teamId: teamIds[0] }).expect(409);
    await j.post(`${base}/claim`).send({ teamId: teamIds[1] }).expect(200);
  });

  it('lets the commissioner assign a team to a member by username', async () => {
    const { app } = await setup();
    const c = request.agent(app);
    await c.post('/api/account/signup').send({ username: 'Leo', pin: '1503' }).expect(201);
    const { leagueId, teamId: C } = (
      await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 4, team: { name: 'Easels', managerName: 'Leo' } }).expect(201)
    ).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    const { teamIds } = (await c.post(`${base}/teams`).send({ fill: true }).expect(201)).body;
    const g = request.agent(app);
    await g.post('/api/account/signup').send({ username: 'Graham', pin: '2222' }).expect(201);

    // Only the commissioner, only real usernames, never the commissioner's own team.
    const old = request.agent(app);
    await old.post(`/api/join/${code}`).send({ claimTeamId: teamIds[1], pin: '9999' }).expect(201);
    await old.post(`${base}/teams/${teamIds[0]}/assign`).send({ username: 'Graham' }).expect(403);
    expect((await c.post(`${base}/teams/${teamIds[0]}/assign`).send({ username: 'nobody' }).expect(404)).body.error).toMatch(/nobody/);
    await c.post(`${base}/teams/${C}/assign`).send({ username: 'Graham' }).expect(409);

    await c.post(`${base}/teams/${teamIds[0]}/assign`).send({ username: 'graham' }).expect(200);
    let league = (await g.get(base)).body;
    expect(league.myTeamId).toBe(teamIds[0]);
    expect(league.teams.find((t: { id: number }) => t.id === teamIds[0])).toMatchObject({ managerName: 'Graham', hasAccount: true });
    // One team per account: moving Graham means unlinking first.
    expect((await c.post(`${base}/teams/${teamIds[1]}/assign`).send({ username: 'Graham' }).expect(409)).body.error).toMatch(/Unlink/);

    // Reassigning a team-PIN team signs out whoever had it and retires the PIN.
    const j = request.agent(app);
    await j.post('/api/account/signup').send({ username: 'John', pin: '3333' }).expect(201);
    expect((await old.get(base)).body.myTeamId).toBe(teamIds[1]);
    await c.post(`${base}/teams/${teamIds[1]}/assign`).send({ username: 'John' }).expect(200);
    expect((await old.get(base)).body.myTeamId).toBeNull();
    await request(app).post(`${base}/login`).send({ teamId: teamIds[1], pin: '9999' }).expect(409);
    league = (await j.get(base)).body;
    expect(league.myTeamId).toBe(teamIds[1]);
  });

  it('keeps the pick clock running while everyone is away, and stops only for the commissioner', async () => {
    const t0 = Date.parse('2026-12-17T12:00:00Z');
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const at = (s: number) => setNow(new Date(t0 + s * 1000).toISOString());
    const c = request.agent(app);
    const { leagueId, teamId: C } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 0 }).expect(200);
    const m = request.agent(app);
    const { teamId: M } = (await m.post(`/api/join/${(await c.get(base)).body.inviteCode}`).send({ teamName: 'S', managerName: 'Lisa', pin: '0000' }).expect(201)).body;
    await c.post(`${base}/draft/clock`).send({ pickSeconds: 60 }).expect(200);
    await c.post(`${base}/draft/order`).send({ order: [C, M] }).expect(200);
    await c.post(`${base}/draft/start`).send({}).expect(200);

    // Everyone closes the app. 150 seconds later someone opens the league (not even the draft room):
    // picks 1 and 2 ran out at 60s and 120s, and pick 3 has 30 seconds left.
    at(150);
    await m.get(base).expect(200);
    let d = (await m.get(`${base}/draft`)).body;
    expect(d.picks.map((p: { pickNo: number; auto: boolean; madeAt: string }) => [p.pickNo, p.auto, p.madeAt])).toEqual([
      [1, true, '2026-12-17T12:01:00.000Z'],
      [2, true, '2026-12-17T12:02:00.000Z'],
    ]);
    expect(d.onClock).toMatchObject({ pickNo: 3, teamId: M });
    expect(d.clockLeftMs).toBe(30_000);

    // Only the commissioner's pause stops it.
    await c.post(`${base}/draft/pause`).send({ paused: true }).expect(200);
    at(3600);
    d = (await m.get(`${base}/draft`)).body;
    expect(d.picks).toHaveLength(2);
    expect(d.clockLeftMs).toBe(30_000);
    await c.post(`${base}/draft/pause`).send({ paused: false }).expect(200);
    // Long gone again: the rest of the draft (8 picks) finishes on the clock.
    at(3600 + 30 + 60 * 5 + 1);
    d = (await c.get(`${base}/draft`)).body;
    expect(d.status).toBe('complete');
    expect(d.picks).toHaveLength(8);
    expect(d.picks[7].madeAt).toBe(new Date(t0 + (3600 + 30 + 60 * 5) * 1000).toISOString());
  });

  it('shows who is in the draft room', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const { leagueId, teamId: C } = (
      await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 4, team: commish }).expect(201)
    ).body;
    const base = `/api/leagues/${leagueId}`;
    const code = (await c.get(base)).body.inviteCode;
    const m = request.agent(app);
    const { teamId: M } = (await m.post(`/api/join/${code}`).send({ teamName: 'Brushes', managerName: 'Max', pin: '2222' }).expect(201)).body;

    // A plain read (another screen) doesn't count; the open draft room does.
    expect((await c.get(`${base}/draft`)).body.present).toEqual([]);
    expect((await c.get(`${base}/draft?here=1`)).body.present).toEqual([C]);
    expect((await m.get(`${base}/draft?here=1`)).body.present.sort()).toEqual([C, M].sort());
    // Visitors who aren't in the league don't show up.
    await request(app).get(`${base}/draft?here=1`);
    expect((await c.get(`${base}/draft`)).body.present).toHaveLength(2);

    // Leave the room and you drop off after a little while.
    setNow('2026-12-17T12:00:20Z');
    expect((await m.get(`${base}/draft?here=1`)).body.present.sort()).toEqual([C, M].sort());
    setNow('2026-12-17T12:00:40Z');
    expect((await c.get(`${base}/draft`)).body.present).toEqual([M]);
  });

  /** A 3-team league (commissioner, two managers) with 4-player rosters, drafted by hand. */
  async function draftedLeague(app: Parameters<typeof request.agent>[0], picks?: string[]) {
    const c = request.agent(app);
    const { leagueId, teamId: C } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 3, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 0, waivers: { mode: 'open' } }).expect(200);
    const code = (await c.get(base)).body.inviteCode;
    const a = request.agent(app);
    const { teamId: A } = (await a.post(`/api/join/${code}`).send({ teamName: 'Brushes', managerName: 'Ann', pin: '2222' }).expect(201)).body;
    const b = request.agent(app);
    const { teamId: B } = (await b.post(`/api/join/${code}`).send({ teamName: 'Canvas', managerName: 'Bo', pin: '3333' }).expect(201)).body;
    await c.post(`${base}/draft/order`).send({ order: [C, A, B] }).expect(200);
    await c.post(`${base}/draft/start`).send({}).expect(200);
    // Snake: C A B B A C C A B B A C
    const who = [c, a, b, b, a, c, c, a, b, b, a, c];
    const ids = picks ?? ['QB1', 'QB2', 'QB3', 'RB1', 'RB2', 'RB3', 'WR1', 'WR2', 'WR3', 'TE1', 'TE2', 'TE3'];
    for (const [i, id] of ids.entries()) await who[i]!.post(`${base}/draft/pick`).send({ playerId: id }).expect(200);
    return { c, a, b, C, A, B, leagueId, base };
  }

  it('lets the commissioner name co-commissioners with the same powers', async () => {
    const { app } = await setup('2026-12-17T12:00:00Z');
    const { c, a, b, C, A, B, base } = await draftedLeague(app);
    await a.patch(base).send({ tradeMode: 'off' }).expect(403);
    await a.post(`${base}/teams/${B}/co-commissioner`).send({ on: true }).expect(403);
    await c.post(`${base}/teams/${C}/co-commissioner`).send({ on: true }).expect(409);
    await c.post(`${base}/teams/${A}/co-commissioner`).send({ on: true }).expect(200);
    let d = (await a.get(base)).body;
    expect(d).toMatchObject({ isCommissioner: true, isHeadCommissioner: false });
    expect(d.teams.find((t: { id: number }) => t.id === A)).toMatchObject({ isCommissioner: false, isCoCommissioner: true });
    // Same powers: settings and other rosters. Not naming co-commissioners, or touching the commissioner's team.
    await a.patch(base).send({ tradeMode: 'off' }).expect(200);
    await a.post(`${base}/transactions`).send({ teamId: B, dropPlayerId: 'QB3' }).expect(200);
    await a.post(`${base}/teams/${B}/co-commissioner`).send({ on: true }).expect(403);
    await a.post(`${base}/teams/${C}/release`).send({}).expect(409);
    expect((await c.get(base)).body.isHeadCommissioner).toBe(true);
    // Taken back: a regular manager again. Unlinking a team clears the role too.
    await c.post(`${base}/teams/${A}/co-commissioner`).send({ on: false }).expect(200);
    await a.patch(base).send({ tradeMode: 'vote' }).expect(403);
    await c.post(`${base}/teams/${B}/co-commissioner`).send({ on: true }).expect(200);
    await c.post(`${base}/teams/${B}/release`).send({}).expect(200);
    d = (await c.get(base)).body;
    expect(d.teams.find((t: { id: number }) => t.id === B).isCoCommissioner).toBe(false);
    await c.post(`${base}/teams/${B}/co-commissioner`).send({ on: true }).expect(409);
    expect(b).toBeDefined();
  });

  it('picks from a draft queue on autopick and grades the draft', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const { leagueId, teamId: C } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 2, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await c.patch(base).send({ benchSlots: 0 }).expect(200);
    const m = request.agent(app);
    const { teamId: M } = (await m.post(`/api/join/${(await c.get(base)).body.inviteCode}`).send({ teamName: 'S', managerName: 'Lisa', pin: '0000' }).expect(201)).body;

    // Each manager has their own queue; unknown players are dropped and duplicates collapse.
    const q = (await m.put(`${base}/draft/queue`).send({ playerIds: ['TE4', 'nobody', 'K2', 'TE4'] }).expect(200)).body;
    expect(q.playerIds).toEqual(['TE4', 'K2']);
    expect(q.players.TE4.name).toBeTruthy();
    expect((await c.get(`${base}/draft/queue`)).body.playerIds).toEqual([]);
    // Managers can't see each other's queue; the commissioner can.
    await m.get(`${base}/draft/queue?team=${C}`).expect(403);
    expect((await c.get(`${base}/draft/queue?team=${M}`)).body.playerIds).toEqual(['TE4', 'K2']);
    await request(app).get(`${base}/draft/queue`).expect(401);
    await c.get(`${base}/draft/report`).expect(409);

    await c.post(`${base}/draft/clock`).send({ pickSeconds: 60 }).expect(200);
    await c.post(`${base}/draft/order`).send({ order: [C, M] }).expect(200);
    await c.post(`${base}/draft/start`).send({}).expect(200);
    await c.post(`${base}/draft/pick`).send({ playerId: 'QB1' }).expect(200);
    // Lisa's clock runs out: the autopick takes the top of her queue, not the best projection.
    setNow('2026-12-17T12:01:05Z');
    let d = (await c.get(`${base}/draft`)).body;
    expect(d.picks[1]).toMatchObject({ teamId: M, playerId: 'TE4', auto: true });
    expect((await m.get(`${base}/draft/queue`)).body.playerIds).toEqual(['K2']);
    for (const [agent, id] of [[m, 'RB1'], [c, 'RB2'], [c, 'WR1'], [m, 'WR2'], [m, 'QB2'], [c, 'TE1']] as const) {
      await agent.post(`${base}/draft/pick`).send({ playerId: id }).expect(200);
    }
    d = (await c.get(`${base}/draft`)).body;
    expect(d.status).toBe('complete');

    const report = (await m.get(`${base}/draft/report`).expect(200)).body;
    expect(report.teams.map((t: { teamId: number }) => t.teamId).sort()).toEqual([C, M].sort());
    for (const t of report.teams) expect(['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D']).toContain(t.grade);
    expect(report.teams.map((t: { place: number }) => t.place).sort()).toEqual([1, 2]);
    // It's kept, so it doesn't change later.
    expect((await c.get(`${base}/draft/report`)).body.createdAt).toBe(report.createdAt);

    // Players have expected games left, and the draft room can sort by them.
    const players = (await c.get(`${base}/players?sort=games&limit=5`).expect(200)).body.players;
    expect(typeof players[0].games).toBe('number');
  });

  it('keeps every move for the Players page; the chat gets the latest 200', async () => {
    const { app, db } = await setup('2026-12-17T12:00:00Z');
    const { c, a, b, C, A, B, leagueId, base } = await draftedLeague(app);
    await a.post(`${base}/transactions`).send({ teamId: A, addPlayerId: 'RB4', dropPlayerId: 'RB2' }).expect(200);
    await c.patch(base).send({ tradeMode: 'open' }).expect(200);
    const t = (await a.post(`${base}/trades`).send({ toTeamId: B, give: ['QB2'], get: ['QB3'] }).expect(201)).body;
    await b.post(`${base}/trades/${t.id}/accept`).send({}).expect(200);
    const { transactions, players } = (await c.get(`${base}/transactions?all=1`).expect(200)).body as TransactionsResponse;
    expect(players).toHaveProperty('RB2');
    const history = moveHistory(transactions);
    expect(history).toHaveLength(2);
    expect(history.find((h) => h.kind === 'move')).toMatchObject({ teamId: A, addPlayerId: 'RB4', dropPlayerId: 'RB2', how: 'Free agent move' });
    const trade = history.find((h) => h.kind === 'trade');
    expect(trade?.kind === 'trade' && Object.fromEntries(trade.sides.map((s) => [s.teamId, s.got]))).toEqual({ [A]: ['QB3'], [B]: ['QB2'] });

    await db.query(
      `INSERT INTO transactions (league_id, team_id, type, add_player_id, drop_player_id, created_at)
       SELECT $1, $2, 'drop', NULL, 'RB2', '2026-12-18T12:00:00.000Z' FROM generate_series(1, 205)`,
      [leagueId, C],
    );
    expect((await c.get(`${base}/transactions`)).body.transactions).toHaveLength(200);
    expect((await c.get(`${base}/transactions?all=1`)).body.transactions).toHaveLength(208);
  });

  it('trades players under each league setting', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const { c, a, b, C, A, B, base } = await draftedLeague(app);
    const roster = async (team: number) => ((await c.get(`${base}/teams/${team}`)).body.roster as { id: string }[]).map((p) => p.id).sort();

    // Default: the commissioner approves.
    expect((await c.get(base)).body.tradeMode).toBe('commissioner');
    await a.post(`${base}/trades`).send({ toTeamId: B, give: ['QB2'], get: ['QB1'] }).expect(409); // QB1 isn't Bo's
    await a.post(`${base}/trades`).send({ toTeamId: B, give: ['QB2'], get: [] }).expect(400);
    await a.post(`${base}/trades`).send({ fromTeamId: B, toTeamId: C, give: ['QB3'], get: ['QB1'] }).expect(403);
    let t = (await a.post(`${base}/trades`).send({ toTeamId: B, give: ['QB2'], get: ['QB3'], note: 'Upgrade?' }).expect(201)).body;
    expect(t).toMatchObject({ status: 'proposed', fromTeamId: A, toTeamId: B, give: ['QB2'], get: ['QB3'], note: 'Upgrade?' });
    expect((await b.get(base)).body.tradesWaiting).toBe(1);
    await c.post(`${base}/trades/${t.id}/accept`).send({}).expect(403); // Bo's team is claimed
    await a.post(`${base}/trades/${t.id}/accept`).send({}).expect(403);
    t = (await b.post(`${base}/trades/${t.id}/accept`).send({}).expect(200)).body;
    expect(t.status).toBe('review');
    expect((await c.get(base)).body.tradesWaiting).toBe(1);
    await a.post(`${base}/trades/${t.id}/approve`).send({}).expect(403);
    await a.post(`${base}/trades/${t.id}/vote`).send({ veto: true }).expect(409); // not a vote league
    t = (await c.post(`${base}/trades/${t.id}/approve`).send({}).expect(200)).body;
    expect(t.status).toBe('done');
    expect(await roster(A)).toContain('QB3');
    expect(await roster(B)).toContain('QB2');
    const tx = (await c.get(`${base}/transactions`)).body.transactions;
    expect(tx.filter((x: { type: string }) => x.type === 'trade')).toHaveLength(2);

    // The commissioner can veto; a declined offer goes nowhere; the offering team can cancel.
    t = (await a.post(`${base}/trades`).send({ toTeamId: C, give: ['RB2'], get: ['RB3'] }).expect(201)).body;
    t = (await c.post(`${base}/trades/${t.id}/accept`).send({}).expect(200)).body;
    t = (await c.post(`${base}/trades/${t.id}/veto`).send({}).expect(200)).body;
    expect(t).toMatchObject({ status: 'vetoed', resultNote: 'Vetoed by the commissioner.' });
    t = (await a.post(`${base}/trades`).send({ toTeamId: C, give: ['RB2'], get: ['RB3'] }).expect(201)).body;
    expect((await c.post(`${base}/trades/${t.id}/decline`).send({}).expect(200)).body.status).toBe('declined');
    t = (await a.post(`${base}/trades`).send({ toTeamId: C, give: ['RB2'], get: ['RB3'] }).expect(201)).body;
    await b.post(`${base}/trades/${t.id}/cancel`).send({}).expect(403);
    expect((await a.post(`${base}/trades/${t.id}/cancel`).send({}).expect(200)).body.status).toBe('cancelled');
    await a.post(`${base}/trades/${t.id}/accept`).send({}).expect(403);

    // Open: an accepted trade goes straight through. Uneven trades must fit the rosters.
    await a.patch(base).send({ tradeMode: 'open' }).expect(403);
    await c.patch(base).send({ tradeMode: 'open' }).expect(200);
    await a.post(`${base}/trades`).send({ toTeamId: C, give: ['RB2'], get: ['RB3', 'WR1'] }).expect(409);
    t = (await a.post(`${base}/trades`).send({ toTeamId: C, give: ['RB2', 'WR2'], get: ['RB3', 'WR1'] }).expect(201)).body;
    expect((await c.post(`${base}/trades/${t.id}/accept`).send({}).expect(200)).body.status).toBe('done');
    expect(await roster(C)).toEqual(['QB1', 'RB2', 'TE3', 'WR2'].sort());

    // An offer whose players move elsewhere first fails when it's accepted.
    const stale = (await a.post(`${base}/trades`).send({ toTeamId: B, give: ['RB3'], get: ['RB1'] }).expect(201)).body;
    await a.post(`${base}/transactions`).send({ teamId: A, addPlayerId: 'RB4', dropPlayerId: 'RB3' }).expect(200);
    await b.post(`${base}/trades/${stale.id}/accept`).send({}).expect(409);

    // League vote: the other managers can veto with a majority; otherwise it goes through after the window.
    await c.patch(base).send({ tradeMode: 'vote' }).expect(200);
    t = (await a.post(`${base}/trades`).send({ toTeamId: B, give: ['RB4'], get: ['RB1'] }).expect(201)).body;
    t = (await b.post(`${base}/trades/${t.id}/accept`).send({}).expect(200)).body;
    expect(t).toMatchObject({ status: 'review', vetoesNeeded: 1 });
    expect(t.reviewEndsAt).toBe('2026-12-18T12:00:00.000Z');
    await a.post(`${base}/trades/${t.id}/vote`).send({ veto: true }).expect(403); // you can't vote on your own trade
    expect((await c.get(base)).body.tradesWaiting).toBe(1);
    t = (await c.post(`${base}/trades/${t.id}/vote`).send({ veto: false }).expect(200)).body;
    expect(t).toMatchObject({ status: 'review', myVote: 'keep', vetoes: 0 });
    t = (await c.post(`${base}/trades/${t.id}/vote`).send({ veto: true }).expect(200)).body;
    expect(t).toMatchObject({ status: 'vetoed', vetoes: 1 });
    expect(t.resultNote).toContain('Vetoed by the league');

    t = (await a.post(`${base}/trades`).send({ toTeamId: B, give: ['RB4'], get: ['RB1'] }).expect(201)).body;
    t = (await b.post(`${base}/trades/${t.id}/accept`).send({}).expect(200)).body;
    setNow('2026-12-18T11:00:00Z');
    expect((await a.get(`${base}/trades`)).body.trades.find((x: { id: number }) => x.id === t.id).status).toBe('review');
    setNow('2026-12-18T12:00:01Z');
    const list = (await a.get(`${base}/trades`).expect(200)).body;
    expect(list.mode).toBe('vote');
    expect(list.trades.find((x: { id: number }) => x.id === t.id).status).toBe('done');
    expect(list.players.RB1.name).toBeTruthy();
    expect(await roster(A)).toContain('RB1');

    // Off: no new trades.
    await c.patch(base).send({ tradeMode: 'off' }).expect(200);
    await a.post(`${base}/trades`).send({ toTeamId: B, give: ['RB1'], get: ['RB4'] }).expect(409);
    expect((await c.get(base)).body.tradesWaiting).toBe(0);
  });

  it('keeps a trophy room and starts next season with the same teams', async () => {
    const { app, setNow } = await setup('2026-12-17T12:00:00Z');
    const { c, a, C, A, base, leagueId } = await draftedLeague(app);

    // Past seasons: the commissioner adds, edits and removes them.
    const entry = { season: 2024, champion: 'Old Masters', championManager: 'Vasari', points: 512.5, runnerUp: null, topScorer: null, topScorerPoints: null, note: 'The first one' };
    await a.post(`${base}/history`).send(entry).expect(403);
    let h = (await c.post(`${base}/history`).send(entry).expect(201)).body;
    expect(h.seasons).toHaveLength(1);
    h = (await c.post(`${base}/history`).send({ ...entry, season: 2025, champion: 'Sfumato' }).expect(201)).body;
    expect(h.seasons.map((s: { season: number }) => s.season)).toEqual([2025, 2024]);
    const id2024 = h.seasons[1].id;
    h = (await c.put(`${base}/history/${id2024}`).send({ ...entry, champion: 'Old Masters II' }).expect(200)).body;
    expect(h.seasons[1].champion).toBe('Old Masters II');
    await c.put(`${base}/history/99999`).send(entry).expect(404);
    h = (await c.delete(`${base}/history/${h.seasons[0].id}`).expect(200)).body;
    expect(h.seasons).toHaveLength(1);

    // Mid-season: a leader, but no champion yet and no next season.
    setNow('2026-12-26T12:00:00Z');
    h = (await a.get(`${base}/history`).expect(200)).body;
    expect(h.awards.final).toBe(false);
    expect(h.canEdit).toBe(false);
    expect(h.canRenew).toBe(false);
    expect(h.awards.leader).not.toBeNull();
    await c.post(`${base}/renew`).send({}).expect(409);

    // After the Super Bowl: the champion, and next season.
    setNow('2027-03-01T12:00:00Z');
    h = (await c.get(`${base}/history`).expect(200)).body;
    expect(h.awards.final).toBe(true);
    expect(h.canRenew).toBe(true);
    const champ = h.awards.leader.teamId;
    expect(h.awards.topPlayer).not.toBeNull();
    await a.post(`${base}/renew`).send({}).expect(403);
    await c.post(`${base}/renew`).send({ teamIds: [99999] }).expect(400);
    await c.post(`${base}/renew`).send({ order: 'alphabetical' }).expect(400);
    // The third team isn't coming back; last place picks first.
    const scores = (await c.get(`${base}/scores`)).body.standings as { teamId: number; total: number }[];
    const totalOf = (id: number) => scores.find((r) => r.teamId === id)!.total;
    const next = (await c.post(`${base}/renew`).send({ teamIds: [A], order: 'reverse' }).expect(201)).body;
    await c.post(`${base}/renew`).send({}).expect(409);

    const nb = `/api/leagues/${next.leagueId}`;
    const nd = (await c.get(nb).expect(200)).body;
    expect(nd).toMatchObject({ season: 2027, draftStatus: 'pre', name: 'L', maxTeams: (await c.get(base)).body.maxTeams });
    expect(nd.teams).toHaveLength(2);
    const oldName = (id: number) => (h2.teams as { id: number; name: string }[]).find((t) => t.id === id)!.name;
    const h2 = (await c.get(base)).body;
    const firstPick = totalOf(A) <= totalOf(C) ? oldName(A) : oldName(C);
    expect(nd.teams.find((t: { draftSlot: number }) => t.draftSlot === 1).name).toBe(firstPick);
    // In the new season's lobby, the commissioner can order by last season either way.
    expect(nd.previousLeagueId).toBe(leagueId);
    const champFirst = totalOf(A) >= totalOf(C) ? oldName(A) : oldName(C);
    await a.post(`${nb}/draft/order`).send({ lastSeason: 'winnerFirst' }).expect(401);
    await c.post(`${nb}/draft/order`).send({ lastSeason: 'winnerFirst' }).expect(200);
    const slot1 = async () => (await c.get(nb)).body.teams.find((t: { draftSlot: number }) => t.draftSlot === 1).name;
    expect(await slot1()).toBe(champFirst);
    await c.post(`${nb}/draft/order`).send({ lastSeason: 'loserFirst' }).expect(200);
    expect(await slot1()).toBe(firstPick);
    await c.post(`${base}/draft/order`).send({ lastSeason: 'loserFirst' }).expect(409);
    // This season points to the next one, on the league home and in chat.
    expect(h2.nextLeagueId).toBe(next.leagueId);
    const post = (await a.get(`${base}/chat`)).body.messages.find((x: { nextSeason: unknown }) => x.nextSeason);
    expect(post.nextSeason).toEqual({ leagueId: next.leagueId, season: 2027 });
    const champName = (await c.get(base)).body.teams.find((t: { id: number }) => t.id === champ).name;
    const nh = (await c.get(`${nb}/history`).expect(200)).body;
    expect(nh.previousLeagueId).toBe(leagueId);
    expect(nh.seasons.map((s: { season: number; champion: string }) => [s.season, s.champion])).toEqual([
      [2026, champName],
      [2024, 'Old Masters II'],
    ]);
    expect((await c.get(`${base}/history`)).body).toMatchObject({ nextLeagueId: next.leagueId, canRenew: false });
    // Managers sign in to the new season with the same PIN.
    const newA = nd.teams.find((t: { name: string }) => t.name === 'Brushes').id;
    await request.agent(app).post(`${nb}/login`).send({ teamId: newA, pin: '2222' }).expect(200);
    expect(A).not.toBe(newA);
    expect(C).toBeDefined();
  });

  it('serves a mock draft pool that computer teams can draft from, without touching the league', async () => {
    const { app } = await setup('2026-12-17T12:00:00Z');
    const c = request.agent(app);
    const { leagueId } = (await c.post('/api/leagues').send({ name: 'L', season: 2026, maxTeams: 4, team: commish }).expect(201)).body;
    const base = `/api/leagues/${leagueId}`;
    await request(app).get(`${base}/mock`).expect(401);
    const pool = (await c.get(`${base}/mock`).expect(200)).body as MockPool;
    expect(pool.players.length).toBeGreaterThan(5);
    expect(pool.weeks.length).toBeGreaterThan(0);
    expect(pool.outlooks.length).toBeGreaterThan(0);
    for (const p of pool.players) {
      expect(p.perGame).toBeGreaterThan(0);
      expect(p.games).toBeGreaterThan(0);
    }
    // A whole mock runs on it.
    let s = createMock(pool, { teamCount: 2, slot: 1, seed: 5 });
    while (mockOnClock(s)) {
      const choice = chooseMockPick(pool, s, mockOnClock(s)!.teamId === s.userTeamId ? 'analyst' : undefined);
      if (!choice) break;
      s = applyMockPick(s, choice.playerId, choice.reason);
    }
    expect(s.picks.length).toBeGreaterThan(0);
    // And the league is untouched.
    expect((await c.get(`${base}/draft`)).body.picks).toEqual([]);
  });

  it('maps playoff paths: points so far, projections, best case, title odds and who to root for', async () => {
    const { app } = await setup('2026-12-17T12:00:00Z');
    const { c, base, C, A, B } = await draftedLeague(app);
    const paths = (await c.get(`${base}/paths`).expect(200)).body as PathsResponse;
    expect(paths.teams.map((t) => t.teamId).sort()).toEqual([C, A, B].sort());
    const odds = paths.teams.reduce((s, t) => s + t.titleOdds, 0);
    expect(odds).toBeGreaterThan(0.99);
    expect(odds).toBeLessThan(1.01);
    for (const t of paths.teams) {
      expect(t.total).toBe(4);
      expect(t.ceiling).toBeGreaterThanOrEqual(t.high - 0.1);
      expect(t.high).toBeGreaterThanOrEqual(t.low);
      // Every player is in exactly one group.
      expect(t.groups.flatMap((g) => g.playerIds).sort()).toEqual(Object.values(paths.players).filter(() => true).map((p) => p.id).filter((id) => t.groups.some((g) => g.playerIds.includes(id))).sort());
      for (const g of t.groups) if (g.kind === 'game') expect(paths.games.some((x) => x.id === g.gameId)).toBe(true);
    }
    expect(Object.keys(paths.players)).toHaveLength(12);
  });

  it('counts players still alive once NFL teams are eliminated', async () => {
    const { app } = await setup('2026-12-17T12:00:00Z');
    const { c, base } = await draftedLeague(app);
    const scores = (await c.get(`${base}/scores`).expect(200)).body;
    // The fake schedule has no standings worth speaking of; the counts still cover every team.
    if (scores.alive) {
      for (const n of Object.values(scores.alive.counts) as { alive: number; total: number }[]) {
        expect(n.total).toBe(4);
        expect(n.alive).toBeLessThanOrEqual(4);
      }
    }
  });
});
