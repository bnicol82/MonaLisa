/**
 * A small stand-in for the Sleeper API, for offline development and UI testing.
 *   npm run mock:sleeper            # serves http://localhost:4010/v1
 *   SLEEPER_BASE_URL=http://localhost:4010/v1 npm run dev
 * Player names here are made up; stats are random but stable per player/week.
 */
import http from 'node:http';

const PORT = Number(process.env.MOCK_SLEEPER_PORT ?? 4010);
const TEAMS = ['KC', 'BUF', 'BAL', 'PHI', 'DET', 'SF', 'GB', 'LAR', 'HOU', 'PIT', 'DEN', 'MIN', 'WAS', 'TB'];
const FIRST = ['Leo', 'Rafa', 'Sandro', 'Tiziano', 'Gio', 'Piero', 'Andrea', 'Luca', 'Matteo', 'Dario', 'Enzo', 'Bruno'];
const LAST = ['Verrocchio', 'Bellini', 'Ghirlandaio', 'Lippi', 'Mantegna', 'Uccello', 'Masaccio', 'Botticelli', 'Perugino', 'Cellini', 'Donatello', 'Giotto'];

type Raw = Record<string, unknown>;
const players: Record<string, Raw> = {};
let rank = 1;
const counts: Record<string, number> = { QB: 16, RB: 28, WR: 36, TE: 16, K: 14 };
for (const [pos, n] of Object.entries(counts)) {
  for (let i = 0; i < n; i++) {
    const id = String(1000 + rank);
    players[id] = {
      player_id: id,
      first_name: FIRST[(i * 7 + pos.length) % FIRST.length],
      last_name: LAST[(i * 5 + rank) % LAST.length],
      position: pos,
      fantasy_positions: [pos],
      team: TEAMS[i % TEAMS.length],
      active: true,
      status: 'Active',
      injury_status: i % 11 === 3 ? 'Questionable' : null,
      injury_body_part: i % 11 === 3 ? 'Ankle' : null,
      practice_participation: i % 11 === 3 ? 'Limited' : null,
      search_rank: rank,
      number: 1 + ((rank * 7) % 98),
      age: 22 + (rank % 11),
      years_exp: rank % 10,
      height: String(68 + (rank % 9)),
      weight: String(185 + (rank % 60)),
      college: ['Florence State', 'Venice Tech', 'Milan A&M', 'Siena'][rank % 4],
      depth_chart_position: pos,
      depth_chart_order: 1 + (i % 3),
      news_updated: Date.now() - (rank % 20) * 3_600_000,
      espn_id: String(4_000_000 + rank++),
    };
  }
}
const CITY: Record<string, [string, string]> = {
  KC: ['Kansas City', 'Chiefs'], BUF: ['Buffalo', 'Bills'], BAL: ['Baltimore', 'Ravens'], PHI: ['Philadelphia', 'Eagles'],
  DET: ['Detroit', 'Lions'], SF: ['San Francisco', '49ers'], GB: ['Green Bay', 'Packers'], LAR: ['Los Angeles', 'Rams'],
  HOU: ['Houston', 'Texans'], PIT: ['Pittsburgh', 'Steelers'], DEN: ['Denver', 'Broncos'], MIN: ['Minnesota', 'Vikings'],
  WAS: ['Washington', 'Commanders'], TB: ['Tampa Bay', 'Buccaneers'],
};
for (const t of TEAMS) {
  players[t] = { first_name: CITY[t][0], last_name: CITY[t][1], position: 'DEF', fantasy_positions: ['DEF'], team: t, active: true, search_rank: rank++ };
}

function rand(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function weekStats(type: string, week: string): Record<string, Raw> {
  const out: Record<string, Raw> = {};
  for (const [id, p] of Object.entries(players)) {
    const r = rand(`${id}:${type}:${week}`);
    const n = (max: number) => Math.floor(r() * max);
    switch (p.position) {
      case 'QB':
        out[id] = { pass_yd: 150 + n(220), pass_td: n(4), pass_int: n(2), rush_yd: n(40) };
        break;
      case 'RB':
        out[id] = { rush_yd: 20 + n(110), rush_td: n(2), rec: n(5), rec_yd: n(45) };
        break;
      case 'WR':
      case 'TE':
        out[id] = { rec: 1 + n(8), rec_yd: 10 + n(110), rec_td: r() < 0.35 ? 1 : 0 };
        break;
      case 'K':
        out[id] = { xpm: n(5), fgm_30_39: n(2), fgm_40_49: n(2), fgm_50p: r() < 0.2 ? 1 : 0 };
        break;
      case 'DEF':
        out[id] = { pts_allow: n(35), sack: n(5), int: n(2), fum_rec: n(2) };
        break;
    }
  }
  return out;
}

const league = {
  league_id: '1180000000000000001',
  name: 'Mona Lisa',
  season: '2026',
  status: 'in_season',
  total_rosters: 4,
  avatar: null,
  roster_positions: ['SUPER_FLEX', 'FLEX', 'FLEX', 'FLEX', 'BN', 'BN'],
  settings: { start_week: 16, playoff_week_start: 0 },
  scoring_settings: { pass_yd: 0.04, pass_td: 4, pass_int: -2, rush_yd: 0.1, rush_td: 6, rec: 1, rec_yd: 0.1, rec_td: 6, fum_lost: -2, xpm: 1, fgm_30_39: 3, fgm_40_49: 4, fgm_50p: 5, sack: 1, int: 2, fum_rec: 2, pts_allow_0: 10, pts_allow_1_6: 7, pts_allow_7_13: 4, pts_allow_14_20: 1, pts_allow_28_34: -1, pts_allow_35p: -4 },
};
const users = [
  { user_id: 'u1', display_name: 'BornClutch', avatar: null, metadata: { team_name: 'Smile Mysteriously' } },
  { user_id: 'u2', display_name: 'Leo', avatar: null, metadata: {} },
  { user_id: 'u3', display_name: 'Lisa', avatar: null, metadata: { team_name: 'Gherardini' } },
  { user_id: 'u4', display_name: 'Salai', avatar: null, metadata: {} },
];

function route(path: string): unknown {
  if (path === '/v1/players/nfl') return players;
  if (path === '/v1/state/nfl') return { season: '2026', season_type: 'regular', week: 15 };
  const user = /^\/v1\/user\/([^/]+)$/.exec(path);
  if (user) return { user_id: 'u1', username: decodeURIComponent(user[1]).toLowerCase(), display_name: decodeURIComponent(user[1]), avatar: null };
  if (/^\/v1\/user\/[^/]+\/leagues\/nfl\/\d+$/.test(path)) return [league];
  if (path === `/v1/league/${league.league_id}`) return league;
  if (path === `/v1/league/${league.league_id}/users`) return users;
  if (path === `/v1/league/${league.league_id}/rosters`) return users.map((u, i) => ({ roster_id: i + 1, owner_id: u.user_id, players: [] }));
  const trending = /^\/v1\/players\/nfl\/trending\/(add|drop)$/.exec(path);
  if (trending) {
    const ids = Object.keys(players).filter((id) => id.startsWith('1'));
    const start = trending[1] === 'add' ? 0 : 40;
    return ids.slice(start, start + 12).map((player_id, i) => ({ player_id, count: Math.round(900_000 / (i + 1)) }));
  }
  const stats = /^\/v1\/stats\/nfl\/(regular|post)\/\d+\/(\d+)$/.exec(path);
  if (stats) return weekStats(stats[1], stats[2]);
  const projections = /^\/v1\/projections\/nfl\/(regular|post)\/\d+\/(\d+)$/.exec(path);
  if (projections) return weekStats(`${projections[1]}-projected`, projections[2]);
  return undefined;
}

http
  .createServer((req, res) => {
    const body = route(new URL(req.url ?? '/', 'http://x').pathname);
    res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json' });
    res.end(body === undefined ? 'null' : JSON.stringify(body));
  })
  .listen(PORT, () => console.log(`Mock Sleeper API on http://localhost:${PORT}/v1`));
