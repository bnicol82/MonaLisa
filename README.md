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

Leagues imported from Sleeper use that league's `scoring_settings` exactly (Sleeper's scoring keys match its stat
keys, so points = Σ stat × weight). Position reception bonuses (`bonus_rec_te` …), yardage milestone bonuses and
defense points/yards-allowed tiers are handled too. Other leagues pick a preset: PPR, Half PPR or Standard.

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
