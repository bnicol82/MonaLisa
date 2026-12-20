import { afterEach, describe, expect, it } from 'vitest';
import { createPgliteDatabase, type DB } from '../src/server/db';
import { AlertService } from '../src/server/alerts';
import type { LeagueService } from '../src/server/service';
import type { AlertKind, AlertPayload } from '../src/shared/alerts';

type Knockouts = Awaited<ReturnType<LeagueService['knockouts']>>;

let db: DB | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

/** Alerts with a stand-in league service; sends are recorded instead of pushed. */
async function alertsWith(service: Partial<Record<keyof LeagueService, unknown>>) {
  db = await createPgliteDatabase();
  await db.query('SELECT 1'); // apply the schema
  const sent: { teamIds: number[]; kind: AlertKind; payload: AlertPayload }[] = [];
  const alerts = new AlertService(db, service as unknown as LeagueService, { send: async () => 'ok' } as never, () => new Date('2026-12-29T12:00:00Z'));
  alerts.sendToTeams = async (teamIds, kind, payload) => {
    sent.push({ teamIds, kind, payload });
    return teamIds.length;
  };
  return { alerts, sent };
}

describe('phone alerts', () => {
  it('tells the team that’s up on waivers its deadline and time left, once per turn', async () => {
    const { alerts, sent } = await alertsWith({
      league: async () => ({ name: 'Gallery' }),
      waiverState: async () => ({
        settings: { timeZone: 'America/New_York' },
        period: { deadline: '2026-12-29T17:00:00.000Z', clockRunning: true, resumesAt: null, onClockTeamId: 2, turn: 1 },
      }),
    });
    const summary = { mode: 'waivers', open: true, week: 17, onClockTeamId: 2, turn: 1, nextOpenAt: null } as const;
    alerts.waivers('L', summary);
    alerts.waivers('L', summary);
    await alerts.settle();
    expect(sent).toEqual([
      {
        teamIds: [2],
        kind: 'waivers',
        payload: expect.objectContaining({
          title: '⏳ You’re up on waivers · Gallery',
          body: 'Deadline Tue, Dec 29 · 12:00 PM ET (5h left). Make your add/drop or pass.',
          url: '/l/L/players',
        }),
      },
    ]);
  });

  it('tells the rest of the league when someone joins, once per team', async () => {
    const { alerts, sent } = await alertsWith({
      league: async () => ({ name: 'Gallery', max_teams: 4 }),
      teams: async () => [
        { id: 1, name: 'Easels', manager_name: 'Ana', pin_hash: 'x', account_id: null },
        { id: 2, name: 'Sfumato', manager_name: 'Bo', pin_hash: null, account_id: 'acc' },
        { id: 3, name: 'Open team', manager_name: 'Team 3', pin_hash: null, account_id: null },
      ],
    });
    alerts.joined('L', 2);
    alerts.joined('L', 2);
    await alerts.settle();
    expect(sent).toEqual([
      {
        teamIds: [1, 3],
        kind: 'joins',
        payload: expect.objectContaining({ title: 'Bo joined Gallery 👋', body: 'Team: Sfumato. 2 of 4 teams are in.', url: '/l/L' }),
      },
    ]);
  });

  it('tells each team how its week went, once', async () => {
    const { alerts, sent } = await alertsWith({
      league: async () => ({ name: 'Gallery' }),
      teams: async () => [
        { id: 1, name: 'Easels' },
        { id: 2, name: 'Sfumato' },
      ],
      recap: async () => ({
        label: 'Week 16',
        teams: [
          { teamId: 2, points: 30.25, total: 30.25, rank: 1, prevRank: null },
          { teamId: 1, points: 12, total: 12, rank: 2, prevRank: null },
        ],
      }),
    });
    alerts.results('L', 16);
    alerts.results('L', 16);
    await alerts.settle();
    expect(sent).toEqual([
      {
        teamIds: [2],
        kind: 'results',
        payload: expect.objectContaining({ title: 'Week 16 results · Gallery', body: 'You scored 30.3 (1st of 2) and sit 1st overall. Top score of the week! 🏆' }),
      },
      {
        teamIds: [1],
        kind: 'results',
        payload: expect.objectContaining({ body: 'You scored 12.0 (2nd of 2) and sit 2nd overall. Top score: Sfumato, 30.3.' }),
      },
    ]);
  });

  it('tells teams when their NFL teams are knocked out, but not about old news', async () => {
    let ko: Knockouts = {
      season: 2026,
      phase: 'regular',
      out: ['NYJ'],
      teams: [
        { teamId: 1, hit: [{ nfl: 'NYJ', players: ['Breece Hall'] }], alive: 3, total: 6 },
        { teamId: 2, hit: [], alive: 4, total: 6 },
      ],
    };
    const { alerts, sent } = await alertsWith({ league: async () => ({ name: 'Gallery' }), knockouts: async () => ko });
    // The first look only records who is already out.
    expect(await alerts.knockouts('L')).toBe(0);
    expect(sent).toEqual([]);
    // Buffalo is eliminated from contention.
    ko = {
      ...ko,
      out: ['NYJ', 'BUF'],
      teams: [
        { teamId: 1, hit: [{ nfl: 'NYJ', players: ['Breece Hall'] }], alive: 3, total: 6 },
        { teamId: 2, hit: [{ nfl: 'BUF', players: ['Josh Allen', 'James Cook'] }], alive: 4, total: 6 },
      ],
    };
    expect(await alerts.knockouts('L')).toBe(1);
    expect(sent).toEqual([
      {
        teamIds: [2],
        kind: 'results',
        payload: expect.objectContaining({
          title: 'BUF eliminated from playoff contention · Gallery',
          body: 'Josh Allen and James Cook play through the regular season, then they’re done.',
          url: '/l/L/team/2',
        }),
      },
    ]);
    // In the playoffs, a loss knocks a team out; each team hears it once.
    sent.length = 0;
    ko = {
      ...ko,
      phase: 'post',
      out: ['NYJ', 'BUF', 'KC'],
      teams: [
        { teamId: 1, hit: [{ nfl: 'NYJ', players: ['Breece Hall'] }, { nfl: 'KC', players: ['Patrick Mahomes'] }], alive: 2, total: 6 },
        { teamId: 2, hit: [{ nfl: 'BUF', players: ['Josh Allen', 'James Cook'] }], alive: 4, total: 6 },
      ],
    };
    expect(await alerts.knockouts('L')).toBe(1);
    expect(await alerts.knockouts('L')).toBe(0);
    expect(sent).toEqual([
      {
        teamIds: [1],
        kind: 'results',
        payload: expect.objectContaining({
          title: '💀 KC knocked out · Gallery',
          body: 'Patrick Mahomes is done for the season. 2 of your 6 players are still alive.',
        }),
      },
    ]);
  });
});
