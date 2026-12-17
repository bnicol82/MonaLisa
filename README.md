# Mona Lisa

Fantasy football for the stretch run: a short league that starts late in the NFL regular season and runs through
the Super Bowl, scored with live stats from the [Sleeper API](https://docs.sleeper.com).

## League rules

| Rule | Default |
| --- | --- |
| Managers | 2–8 (max 8) |
| Start week | Week 16 (any week 1–Super Bowl can be chosen) |
| Season length | Start week → Week 18 → Wild Card → Divisional → Conference Championships → Super Bowl |
| Starters | 4: one **QB/RB/WR/TE** slot, then three **RB/WR/TE/K/DEF** slots |
| Bench | 2 in an 8-manager league (6 players per team); one more bench spot for each manager under 8 |
| Winner | Most total points across all weeks |

Bench size by league size (the commissioner can override it):

| Managers | 8 | 7 | 6 | 5 | 4 | 3 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bench | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| Roster | 6 | 7 | 8 | 9 | 10 | 11 | 12 |

When the bench is on "automatic", it follows the number of teams that are actually in the league when the draft starts.

### How a season works

1. **Create** a league (or **import** one from Sleeper: scoring, managers and, optionally, rosters).
2. **Invite** managers with the six-letter code or the invite link. Each manager picks a PIN to sign in.
3. **Draft**: a snake draft, one round per roster spot. The commissioner sets or randomizes the order and can pick
   for anyone. (Or skip it by copying rosters from the Sleeper league.)
4. **Set lineups** each week. Lineups lock for everyone at the week's first kickoff; if you don't set one, last
   week's carries over. Lock times default to estimates of the NFL schedule and the commissioner can change them.
5. **Free agency** (optional): after the draft, players not on a roster can be added (with a drop if your roster
   is full). Locked weeks keep the lineup that was set, so moves never rewrite past scores.
6. **Scores** come from Sleeper's weekly stats with the league's scoring settings. Live weeks refresh every few
   minutes; a week is treated as final (stat corrections included) seven days after it locks.

## Scoring

New leagues default to the **Mona Lisa league** scoring, copied from the Sleeper "Mona Lisa" league (December 2026):

- Full PPR: 1 per reception, 0.1 per rushing/receiving yard, 6 per rushing/receiving TD
- Passing: 0.04 per yard (1 per 25), **6 per TD**, **−2 per interception**, **−1 per sack taken**
- Kickers: 3 (0–39 yds), 4 (40–49), 5 (50+), −1 missed FG or PAT, 1 per PAT
- Defense: 1 per sack, 2 per INT / fumble recovery / safety / blocked kick, 6 per TD; points allowed
  0 → 10, 1–6 → 7, 7–13 → 4, 14–20 → 1, 21–27 → 0, 28–34 → −1, 35+ → −2

Leagues imported from Sleeper use that league's live `scoring_settings` instead (Sleeper's scoring keys match its
stat keys, so points = Σ stat × weight); the commissioner can re-sync them at any time. Position reception bonuses
(`bonus_rec_te` …), yardage milestone bonuses and defense points/yards-allowed tiers are handled too. PPR, Half PPR
and Standard presets are also available. The engine is checked against Sleeper's own computed points on real stat
lines (`tests/fixtures`).

### About the Sleeper "Mona Lisa" league

The Sleeper league (8 teams, pre-draft for 2026) is set up as `FLEX FLEX FLEX SUPER_FLEX K DEF BN BN` — six
starters including a dedicated K and DEF, because Sleeper has no flex slot that accepts kickers or defenses. Mona Lisa
uses the four-starter format above instead (one QB/RB/WR/TE + three RB/WR/TE/K/DEF + bench). Sleeper's start week
(week 1) is not copied; Mona Lisa leagues default to week 16.

## Running it

Requires Node 20+.

```bash
npm install
npm run dev          # API on :3001, web app on http://localhost:5173 (talks to the real Sleeper API)
npm run dev:mock     # same, against a local fake Sleeper API — handy offline
npm test             # unit + API tests
npm run typecheck
```

Production:

```bash
npm run build
npm start            # serves the API and the built web app on $PORT (default 3001)
```

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `3001` | |
| `DATABASE_PATH` | `./data/monalisa.db` | SQLite file — put it on a persistent disk |
| `SLEEPER_BASE_URL` | `https://api.sleeper.app/v1` | |
| `COOKIE_SECURE` | `0` | Set to `1` behind HTTPS |

Behind an outbound HTTPS proxy, run Node with `NODE_USE_ENV_PROXY=1` (Node ≥ 22.21) so the server's Sleeper
requests use `HTTPS_PROXY`.

Any host with a persistent disk works (Fly.io volume, Render disk, Railway volume, a small VPS). Serverless hosts
without a disk won't keep the SQLite file.

## Project layout

```
src/shared/   rules.ts (roster & slots), weeks.ts (week numbering, lock times), scoring.ts, lineup.ts, draft.ts
src/server/   Express API: app.ts (routes), service.ts (league logic), sleeper.ts (cached Sleeper client), db.ts
src/client/   React app (Vite): pages for create/import, join, standings, team & lineups, draft room, players, settings
tests/        Vitest: rules, weeks, scoring, lineups, and end-to-end API tests against a fake Sleeper
scripts/      mock-sleeper.ts — fake Sleeper API for local development
```

## Sleeper endpoints used

| Purpose | Endpoint |
| --- | --- |
| Find a user's leagues | `/v1/user/<username>`, `/v1/user/<user_id>/leagues/nfl/<season>` |
| League settings, managers, rosters | `/v1/league/<id>`, `/users`, `/rosters` |
| Players (cached daily) | `/v1/players/nfl` |
| Weekly stats | `/v1/stats/nfl/regular/<season>/<week>` and `/v1/stats/nfl/post/<season>/<1-4>` |

Mona Lisa numbers postseason weeks 19 (Wild Card) to 22 (Super Bowl); `src/shared/weeks.ts` maps them to Sleeper's
postseason weeks 1–4.
