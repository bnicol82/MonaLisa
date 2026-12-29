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
2. **Invite** managers with the six-letter code or the invite link. Each manager signs in with their Mona Lisa
   account (or makes one right there) and picks or creates their team. The invite box takes the code, the
   link, or the whole invite message pasted in.
3. **Draft**: a snake draft, one round per roster spot. The commissioner sets or randomizes the order and can pick
   for anyone. (Or skip it by copying rosters from the Sleeper league.) A league that was run back from last season
   can also set the order **by last season's finish**: 📉 last place first or 🏆 champion first. Teams are matched to
   last season by team, then account, then name and manager; new teams go at the end.
   - **Draft time** (optional): the commissioner sets a date and time in the draft lobby and the draft starts by
     itself then (the first time anyone opens the league after that time; the draft room checks every few
     seconds). The league header counts down to it. The commissioner can still start it early.
   - **Pick clock** (optional): a live draft (30 seconds to 10 minutes per pick) or a **slow draft** (1 to 48
     hours per pick, so managers pick whenever suits them). Slow drafts can **pause overnight**: the clock only
     runs between set hours (8 AM–10 PM Eastern by default), and the draft room shows when each pick is due.
     When a team's time runs out, the app drafts the best available player by projection who fits the roster (it
     fills open starting spots first and avoids a third QB or a second kicker). The clock keeps running when
     managers leave the draft room or close the app; only the commissioner's pause stops it. There's no
     background job on Vercel, so picks that ran out are made, in order and stamped with the time each clock
     ran out, the next time anyone opens the league; each next team's clock starts when the previous one ended.
   - The commissioner can **pause** (no picks, clock frozen), **undo** the last pick, change the clock, or
     **reset the draft**: every pick, roster, lineup and add/drop is cleared and the league goes back to the
     lobby (teams, order and clock stay). A finished draft can't be reset once a week has been played.
   - **The pick is in**: the top of the On the Clock card reads the latest pick the way the NFL reads it from the podium ("With
     the fifth pick in the 2026 Family Affairs Draft, The Smiling Sfumatos select Lamar Jackson, quarterback,
     Baltimore Ravens"). The last pick of the draft is crowned Mr. Irrelevant.
   - **Who's in the room**: a green dot marks each manager who has the draft room open right now (in the lobby's
     draft order, on the clock, and in an "In the room" strip during the draft). It clears about 25 seconds after
     they leave or put the app in the background.
4. **Set lineups** each week. By default each player **locks at his own game's kickoff** (times from ESPN's NFL
   scoreboard), so a Sunday starter can still be swapped for a Monday night player until Sunday's kickoff. Players
   whose games have started can't move in, out or between spots; Optimize and Auto-fill leave them alone. Players
   with no game that week (bye or eliminated) lock at the week's last kickoff. My team shows each player's opponent
   and kickoff, then the live score and final. If you don't set a lineup, last week's carries over.
   - Settings → Lineup locks switches the league to **All at once** (every lineup locks at the week's lock time,
     which defaults to the first kickoff). Those times are also the fallback if the schedule can't be loaded.
   - A week scores as soon as it starts. Dropping a player who hasn't played takes him out of that week's lineup;
     one who already played keeps his points there.
5. **Weekly waivers** (the default): after the draft, rosters are locked until each week's waivers open, on the
   Tuesday after that week's games (8 AM Eastern). Teams then take turns, **lowest season points first** (ties: the
   later draft slot goes first). The team on the clock picks up one player (dropping one if full) or passes; each
   team gets a **4-hour turn between 8 AM and 10 PM**: turns run back to back (8–noon, noon–4, 4–8 PM) and a turn
   that wouldn't finish by 10 PM starts at 8 AM the next day, so the next group of teams goes the following
   morning. Every team's time slot is set when waivers open. A team that picks early or **passes** (doesn't want
   anyone) hands the turn to the next team right away, and that team keeps its original deadline — it just gets
   to start sooner. There's no background job, so timeouts are recorded the next time anyone looks.
   - The commissioner can add or drop for any team at any time (labeled in the feed); doing it for the team on the
     clock counts as that team's claim. The commissioner can also skip the team on the clock, open waivers now (or
     restart them with a fresh order), and close them.
   - **Queued claims**: when it isn't your turn, tap the list button next to a free agent (or "Queue a waiver
     claim" on the player card) to line up "add X, drop Y", up to 10, in order. They run the moment your turn
     starts: the first one that still works is your move (it ends your turn), the rest are cleared, and you get a
     phone alert saying how it went. If none work, you're still up and can pick by hand.
   - The waiver list shows who each team picked up and who they dropped. **Transactions** on the Players page lists
     every add, drop and trade since the draft, newest first.
   - Settings → Waivers changes the hours per team, the daily clock window, the time zone, the day and hour waivers
     open, and how many times through the order. Or switch to **open pickups** (anyone, any time, first come first
     served), or turn free agency off.
   Locked weeks keep the lineup that was set, so moves never rewrite past scores.
6. **Scores** come from Sleeper's weekly stats with the league's scoring settings. Live weeks refresh every few
   minutes; a week is treated as final (stat corrections included) seven days after it locks.

## In the app

- **Phone-first, dark UI** with a bottom tab bar (League · My team · Draft · Players · Playoffs · Chat); on a wide screen the
  tabs move to the top. Player photos and NFL logos come from Sleeper's image CDN, with initials as a fallback.
- **Live** (replaces the Draft tab once the draft is done): game day for the week under way. Every team's live
  points, a dot per starter (still to play, playing, done), and a projected final: points so far plus each
  player's projection for the share of his game still to play. Tap a team for its starters with opponent, kickoff
  or live score; "If it ended now" shows the season standings with this week's points; NFL games shows every game as a
  tile (live ones first) with how many league starters are in it; tap one to see them by manager, yours first, with
  each player's points once his game has started. It refreshes every 30 seconds while games are on. The draft board stays
  a tap away.
- **League**: the top 3 as framed portraits on a gallery wall (gold, silver and bronze frames, each with points and the gap to
  first), a leaderboard with rank movement since the last locked week, per-week score bars and
  next week's projections, and weekly awards (Masterpiece of the week, Renaissance man, Starving artist, Forgery)
  that can be shared.
- **My team**: tap a starter, then a bench player (or another starter) to swap; **Optimize** fills the best lineup
  by projections. Changes stay local until **Save**. Points refresh every minute while games are on.
- **Box scores**: once a player has numbers in his game, his row on My team, Live and the League page's lineups shows
  them in fantasy shorthand: `10 CAR, 30 YD · 3/3 REC, 22 YD, 1 TD` (catches out of targets), `28/46 CMP, 311 YD, 1 TD`,
  `4/4 FG, 44 LONG` or `16 PTS ALLOWED, 1 SACK, 4 INT` (`src/shared/statline.ts`). They come from the same Sleeper stats
  the points do.
- **Projections**: Sleeper's weekly projected stat lines, run through the league's own scoring, for the next week
  that hasn't locked. Player lists can be sorted by projection or by Sleeper rank.
- **Draft room**: an "on the clock" card, the next picks, a ticker of recent picks, a color-coded board and
  confetti when the draft wraps up. Player lists show **expected games left** (regular-season games still to play in
  the league's weeks, plus the playoff games the player's NFL team can expect from where it stands; a #1 seed skips
  the Wild Card round) and can be sorted by it.
- **Draft queue** (your watch list): star players to line them up in order: in the draft room before the draft
  (*Scout players*), during it, or on the Players tab until the draft is done. When your pick clock runs out, autopick
  takes the top of your queue that's still there before falling back on the best total projected player who fits.
- **Player filters and sorts** (draft room and Players tab): position, an NFL team or conference, playoff status (playoff
  teams, clinched, in a spot, in the hunt, eliminated), *Healthy only* (no Out, IR or Doubtful), and *My queue*. Sort by
  total projected (per game × expected games left, the number each player shows), rank, seed or games left, highest or
  lowest first. Next week's projection alone isn't a sort, so nobody drafts off one game.
- **Draft report card** (draft room → *Grades*, or *Draft grades* on the Live page): a letter grade for every team
  from the projected points of its best lineup over the rest of the season, plus the steal and the reach of the
  draft (players who went well after or before their rank). Worked out once when the draft ends, so it doesn't
  drift.
- **Players alive**: once NFL teams start getting eliminated, the leaderboard and team pages count each roster's
  players who can still score, and eliminated players are greyed out with an *Eliminated* tag.
- **Trades** (league menu → *Trades*, or *Propose a trade* on another team's page): offer up to 5 players for up to 5.
  The commissioner picks how trades work (Commissioner settings → *Trades*): **off**, **open** (goes through once the
  other manager accepts), **commissioner approves** (the default), or **league vote** (after it's accepted, the other
  managers have 24 hours; a majority of them can veto, otherwise it goes through). The commissioner can approve or
  veto any trade under review. Trades whose players have moved, don't fit the rosters, or are in a game under way
  are refused. Managers get a phone alert for offers, reviews and results, and the menu shows a badge when a trade
  is waiting on you.
- **Print & share boards** (league menu, *Print or save* on the draft board, or the buttons under the leaderboard):
  the **draft board**, an **all-rosters board** laid out like it (every team's starters for the week being set, then
  the bench, with how each player was added and his points as a starter; eliminated players greyed out), and the
  **standings** (points each week, players alive, total and points back). Each comes in **Paper** (for printing) or
  **Night** (for group chats) and can be shared as a picture, saved, or printed on one page. Tap a board to see it
  full size.
- **Trophy room** (league menu): this season's champion (or leader so far), top scorer, best single game and highest
  week, and a list of past champions. The commissioner can add older seasons by hand. When the season is over,
  **Run it back** (also offered on the league home once the Super Bowl is final) makes a new league with the same
  name, managers (accounts and PINs) and settings, a fresh draft and a new invite code, and carries the trophy room
  over with this year's champion added. The commissioner picks who's coming back (open spots fill from the new invite
  link) and the draft order: last place first, champion first, random, or set later. Returning managers get a phone alert, and this
  season's chat and league home link to the new one.
- **Chat**: league chat with emoji reactions and an unread badge on the tab. Mona Lisa posts every pickup and drop (add and drop, add only or drop only), and on waiver weeks who's up, their deadline (time and time left) and who's next, then when the week's waivers are done. Messages
  can be deleted by their author or the commissioner. The **✉️ Messages** tab next to the league chat holds private
  one-on-one messages with each other team (only the two teams see them, photos included), with unread counts on the Chat tab and a
  phone alert (Direct messages, on by default). Type **@** to tag a team (or **@league** for everyone): the
  tagged manager gets a phone alert. The picture button opens **Reactions**: 🔥 Trending, GIFs, 😂 Memes,
  🎬 Clips (short videos; they play silently, tap one for sound), 🏈 Football, ⭐ Favorites (tap the star on any tile)
  and 🕒 Recent (both kept on that phone), plus fantasy quick searches (Trash Talk, Bad Beats, Touchdown, Choke Job,
  Injuries, Victory Lap, I'm Cooked, Referee Blunders, Eliminated, Championship). Tap a tile to see it big (clips play with sound), then **Send**. Search comes from **KLIPY** when it's
  set up (see *GIFs, memes and clips* below).
- **Meme maker** (Reactions → *Make a meme*): original templates (Scoreboard, Eliminated, Breaking news, Wanted,
  Champion, I'm cooked) drawn with the league's own team names, logos and photos, points, standings and players left.
  Each fills in a caption from the standings; change the team, the rival or the text, then **Send to chat**. Whatever
  is typed in the message box goes with it. **📷 Your photo** puts captions on a picture from your phone. Memes are
  kept with the league, only members can see them, and deleting the message deletes the picture.
- **Photos in chat**: the 📷 button (in league chat and private messages) sends a picture from the phone's camera or library, with an optional caption (or
  *Make it a meme* to caption it in the meme maker). Photos are shrunk on the phone first (to 1280 px, under 400 KB),
  kept with the league like memes (a private message's photo opens only for the two teams), and open full screen with a
  tap. *Make it a meme* is in league chat only.
- **Lineup check** (My team): for the week being set, the team page flags an empty starter slot, a starter who is
  Out, on IR or suspended, one whose NFL team doesn't play that week (a bye, or knocked out in the playoffs), and
  Doubtful or Questionable starters, with a **Start …** button for the best healthy bench player who fits the slot.
- **Rest-risk and bye tags** (My team and the player card; labels only, projections don't change): in Week 18,
  starters whose NFL team has clinched its conference's #1 seed get a **😴 May rest** tag and a lineup-check line;
  in the Wild Card week, players on the #1 seed get **🛋 WC bye** (or **WC bye?** while the seed isn't clinched).
  The player card explains why.
- **Phone alerts** (Account page → *Phone alerts*): on draft day, about an hour before a scheduled draft starts, and
  when the draft is on (there are no alerts during the draft itself, so nobody is pinged when they’re on the clock);
  when a new manager joins your league or claims a team (with how many teams are in);
  when your waiver turn comes up (with the deadline and time left; checked every 15 minutes, so a turn that starts
  when the last team’s clock runs out is announced too); for trades; on game day when your lineup has a real problem (once a day, when the
  week's next game is within 30 hours); your weekly result (your score, your place that week and overall) once the
  week's games are final; when an NFL team you have players on is eliminated from playoff contention or knocked out
  of the playoffs (with how many of your players are still alive); when someone @mentions you or starts a poll;
  and, if you switch it on, for every chat message. Each kind can be turned off. They need an account.
  On iPhone, add Mona Lisa to the Home Screen first (Share → *Add to Home Screen*), open it from there and tap
  **Turn on alerts**; Android and desktop Chrome work in the browser. Each device is turned on separately.
- **Week recap card** (League tab → *Week … recap card*): the week's top score, every team's points with standings
  movement, the MVP, the **bench blunder** (the bench player who outscored a starter he could have replaced), the
  photo finish (closest scores) and the biggest climb (or the roughest week). **Share to the group chat** makes a
  picture of it (the phone's share sheet, or a download on a computer). Earlier weeks are a tap away.
- Tap any player for a sheet with their weekly points and projections, who rosters them, their injury and
  practice status, depth-chart spot, bio, how often they were added or dropped on Sleeper today, **ESPN news**
  (the latest ESPN Fantasy note on top: what happened plus RotoWire's analysis, tap to read it all; then ESPN
  stories), and links to their ESPN profile and more news.
- **Co-commissioners**: the commissioner can name other managers co-commissioners in Settings → Teams. They have
  the same powers (settings, draft, waivers, trades, moves for any team) except naming or removing
  co-commissioners, and they can't remove or reassign the commissioner.
- **Players** shows this week's waivers (who's on the clock, the countdown, the order and each team's result) and
  Sleeper's trending adds and drops (all Sleeper leagues, last 24 hours). The Players tab gets a badge on your turn.
- **Add to home screen**: a "Get the app" card on the home page (and "Add to home screen" in the league menu). On
  Android it opens the browser's install prompt; on iPhone and iPad, which have no prompt, it shows the Share →
  Add to Home Screen steps. Hidden once the app is opened from the home screen, or when closed.
- **Playoffs**: opens with both conferences side by side (the **AFC | NFC** view), slot by slot (seeds 1–4, wild cards 1–3, in the hunt, eliminated); **Table** goes back to the full picture for one conference in seed order (division leaders, wild cards, in the
  hunt, eliminated) with W-L-T, win %, division and conference records, points for and against, point
  differential and streak, plus clinch marks (`*` #1 seed, `z` division, `x` playoff spot, `e` eliminated). In the
  postseason it shows who's still alive and the playoff games. Tap a team for its schedule and results, depth chart,
  season stats (passing, rushing, receiving, kicking), injuries and ESPN news (stories, videos and game previews about
  that team); tap a player there for their sheet.
- **Playoff badge**: a small gold medal next to the team of any player on a team in playoff position (or still alive
  in the postseason), everywhere players are listed. Player search has a **Playoff teams** filter and a **Seed**
  sort (both #1 seeds' players first, then the #2s, and so on).
- **Commissioner roster tools**: once the draft is done, the commissioner can add a free agent to any team (choosing
  who leaves if the roster is full) or remove a player from any team; those moves are labeled in the league feed.
  On another team's page a commissioner banner has **Add** (search free agents) and **Remove** (shows a − next to
  every player; **Done** hides them). On the Players page, tapping + on a free agent lets the commissioner pick
  which team gets him (**Add to**). The commissioner's own team follows the league's waiver rules like everyone's.
- **Adding teams** (Commissioner settings → Teams, before the draft): add a team for a manager who isn't on the app
  yet, or **Fill open spots with practice teams** to run a test draft. The commissioner can draft for them; a real
  manager can later claim any of them from the invite link with **This is me**.
- **Assigning teams** (Commissioner settings → Teams → **Assign** / **Reassign**): type a manager's Mona Lisa username
  and the team goes straight into their account, at any point in the season. Any team PIN is retired and whoever was
  signed in to the team with it is signed out. An account holds one team per league (unlink the other first), and the
  commissioner's own team can't be reassigned. Managers can also claim an open team themselves: from the invite link,
  or inside the league from the sign-in menu (**Find your team → This is me**).
- Every team page shows its open bench spots, and a team switcher.
- **Accounts**: one username and a 4–8 digit PIN open every team you own, in every league, on any device (sign in
  once per browser; it's remembered for a year). Usernames ignore capitals. Starting or joining a league needs an
  account, and the team goes straight into it: no team PIN. Your phone's password manager can save the username and
  PIN. The **Account** page (tap your name at the top of the home page, or *Account* in a league's menu) lists your
  teams and changes your username, PIN or phone number (each change asks for your current PIN). **Sign out on this
  device** signs that browser out of the account and every team.
- **Teams from before accounts**: a team that signs in with its own team PIN moves into your account the first time
  you sign in to it with that PIN while signed in to your account (from the league's menu, from the invite link with
  **It's mine**, or **Add a team you already have** on the Account page, which can find leagues by Sleeper username).
  Teams this browser was already signed in to are offered with a checkbox when you create or sign in to your account.
  After the move the team PIN is retired and only the account opens the team. Signed-out browsers can still use a
  team PIN for teams no account owns yet (*Sign in with a team PIN instead*).
- **Forgot your PIN?** With a mobile number on the account, **Forgot your PIN?** texts a code; enter it with a new
  PIN, and the account is signed out everywhere else. This needs texting switched on (see *Texting* below). Without it,
  or without a phone number, the commissioner opens **Commissioner settings → Teams → Unlink** on the manager's team:
  it signs the team out everywhere and the manager claims it again from the invite link (roster and points stay).
  The commissioner's own team can't be unlinked, so commissioners should add a phone number once texting is on.
- Wrong PINs are limited to 8 tries in 15 minutes and 30 a day per account; texted codes to 3 in 15 minutes and 10 a
  day.
- **Your leagues**: the home page (tap the logo) lists every league you're in, with your team, your place (🏆 when
  you lead), season points and how far you are behind first, and this week's points (pulsing green while games are on;
  before the draft, the draft time), and the leagues this
  phone has opened before. Tap a league's name at the top of any league page (or **Switch league** in the menu) to
  jump between leagues.
- **Team profile** (account menu → *Customize your team & app colors*, or the pencil on a team page): pick the
  team's logo (an emoji from the grid or any emoji from the keyboard, an uploaded photo, initials, or the manager's
  Sleeper avatar), a team color (12 gradients, or automatic from the team name) that tints the logo, its ring and
  the team page, plus the team name, manager name and a motto of up to 80 characters shown on the team page. Each
  manager edits their own team; the commissioner can edit any team. Photos are center-cropped to a 320 px square
  JPEG in the browser before upload (300 KB max on the server, JPEG/PNG/WebP only) and stored in the database.
- **App colors**: each person can pick the app's accent colors (Masterpiece, Ocean, Emerald, Royal, Ember, Rose,
  Gallery). It's saved on that device only and doesn't change what anyone else sees. Red for injuries, errors and
  eliminated teams stays red in every theme.
- **Sounds** (made in the browser, no audio files): in the draft room a ticking clock for the last 10 seconds of a
  pick (sharper for the final three), a buzzer when time runs out, a card-slap chime for each pick (a brighter one for
  yours), an alert when you're on the clock, a fanfare when the draft starts and a finale when it ends. Elsewhere: a
  pop for new chat messages, a confirm when a lineup is saved or a message sent, a sparkle when you add a player, a
  whoop when one is dropped, a points jingle on the Live page when your team scores, and an alert when your waiver
  turn starts. **Sounds** and **Play on silent** (iPhone ring switch) are in the league menu; the speaker button in
  the draft room mutes quickly. Saved per device. Sounds start after your first tap on the page (a browser rule).
- **Swipe between tabs**: on a phone, swipe left or right on a page to go to the next or previous tab in the bottom
  bar. Swipes on rows that scroll sideways (filter chips, the week strip, trending players) scroll the row instead,
  and swipes that start at the screen edge are left to the browser's back gesture.
- **Light mode**: a switch in the account menu (also on the home page and under App colors) turns the app light, for
  bright rooms or for screenshots you'll print. Saved per device; printing from the browser always uses light mode.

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

## Deploying on Vercel with Neon (works from a phone)

The repo is ready for Vercel: `vercel.json` runs `npm run build:vercel`, which builds the web app and bundles the API
into one serverless function. League data lives in a Neon Postgres database; the tables are created automatically on
the first request.

1. Go to [vercel.com](https://vercel.com), sign in with GitHub, tap **Add New… → Project** and import
   `bnicol82/MonaLisa` (if it isn't listed, use **Adjust GitHub App Permissions** to give Vercel access to the repo).
   Keep the suggested settings and tap **Deploy**. The site loads, but it says the database isn't connected yet.
2. In the project, open **Storage → Create Database → Neon** (Serverless Postgres). The free plan is plenty. Pick a
   US East region (Vercel functions run in Washington, D.C. by default) and connect it to the project for all
   environments. This adds `DATABASE_URL` to the project.
3. Open **Deployments**, tap **⋯** on the latest one and choose **Redeploy**, so the new setting is picked up.
4. Open the site, tap **Create a league**, enter `BornClutch` and pick the Mona Lisa league. Share the invite code
   with the other managers.

Every push to the branch Vercel watches redeploys the site. Nothing else needs configuring; `SLEEPER_BASE_URL` is
only for testing.

### Phone alerts and the daily run

Alerts are web push notifications; they need no setup. The signing keys are made the first time someone turns alerts
on and kept in the database (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` override them). There's no background worker, so
alerts go out when something happens (a pick, a message), whenever anyone has the league open, and from a **daily
run** at 15:00 UTC (10 AM Eastern) that Vercel calls at `/api/cron/daily`: it starts drafts whose time has come, makes
overdue autopicks, reminds about drafts happening that day, sends the game-day lineup checks, posts the weekly awards
and results once a week's games are final, and sends knockout alerts. Every alert has a key
and goes out once. Optional: add a `CRON_SECRET` environment variable (any long random text) so only Vercel can call
the daily run; without it the run is open but does its work at most once an hour.

### GIFs, memes and clips (optional)

GIF, meme and clip search uses KLIPY. Create an API key at [partner.klipy.com](https://partner.klipy.com) (key name
anything, URL = the app's address, leave the Ads API off), add it in Vercel as `KLIPY_API_KEY` and redeploy. Searches
go through the server so the key stays private; KLIPY gets an anonymous id per member (a hash, never a name) and is
told when something is sent, as its API asks. Messages keep only KLIPY media links. Without the key, Reactions shows
just the meme maker, favorites and recent.

### Texting (PIN resets by text, optional)

PIN resets use [Twilio Verify](https://www.twilio.com/docs/verify), which creates, texts and checks the codes (about
$0.05 per successful reset plus the text, in the US). To switch it on:

1. Make a Twilio account, then in the Twilio console open **Verify → Services → Create new** (any friendly name, such
   as Mona Lisa) with the SMS channel on.
2. In Vercel, open the project's **Settings → Environment Variables** and add `TWILIO_ACCOUNT_SID` and
   `TWILIO_AUTH_TOKEN` (from the Twilio console's account info) and `TWILIO_VERIFY_SERVICE_SID` (the Verify service's
   SID, starting with `VA`). Mark the auth token as sensitive.
3. Redeploy. **Forgot your PIN?** and the phone check on the Account page then work. Without these variables the app
   explains the commissioner's **Unlink** instead.

## Running it locally

Requires Node 20+. Without `DATABASE_URL` the server uses an embedded Postgres (PGlite) stored in `./data/pglite`,
so there is nothing to install.

```bash
npm install
npm run dev          # API on :3001, web app on http://localhost:5173 (talks to the real Sleeper API)
npm run dev:mock     # same, against a local fake Sleeper API — handy offline
npm test             # unit + API tests (in-memory Postgres)
npm run typecheck
```

`TEST_DATABASE_URL=postgres://… npm test` runs the API tests against a real Postgres server instead; each test
creates its own database there.

Self-hosted production (any Node host; set `DATABASE_URL` or keep `PGLITE_DIR` on a persistent disk):

```bash
npm run build
npm start            # serves the API and the built web app on $PORT (default 3001)
```

| Variable | Default | |
| --- | --- | --- |
| `DATABASE_URL` | — | Postgres connection string (Neon on Vercel). `POSTGRES_URL` also works |
| `PGLITE_DIR` | `./data/pglite` | Embedded database folder, used when `DATABASE_URL` is not set |
| `PORT` | `3001` | Local/self-hosted only |
| `SLEEPER_BASE_URL` | `https://api.sleeper.app/v1` | |
| `ESPN_BASE_URL` | `https://site.api.espn.com/apis` | ESPN's public news feeds |
| `COOKIE_SECURE` | `0` | Set to `1` behind HTTPS (always on for Vercel) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` | — | Optional: PIN resets by text through Twilio Verify |
| `KLIPY_API_KEY` | — | Optional: GIF, meme and clip search in chat |
| `CRON_SECRET` | — | Optional: only Vercel may call the daily alerts run |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | made and stored in the database | Optional: web push signing keys |

Behind an outbound HTTPS proxy, run Node with `NODE_USE_ENV_PROXY=1` (Node ≥ 22.21) so the server's Sleeper
requests use `HTTPS_PROXY`.

- **Mock drafts** (league menu → *Mock draft*, or *Practice with a mock draft* in the draft lobby): a full practice
  draft with this league's player pool, roster size and number of teams, against computer teams. Pick your slot,
  how fast the computers pick (instant, quick or live) and your own clock. Each computer team plays one strategy:
  *Spreadsheet Sue* (the Analyst: most expected points over every week left, weighing how many games each NFL team
  should still play), *Captain Chalk* and *Stack Attack* (load up on players from one or two favorite contenders),
  *Vegas Vic* (the Bettor: chases ceilings and long playoff runs), *Hedge Fund Hank* (spreads players over many
  teams so one upset can't sink him), *Chaos Carl* (reaches for big upside) and *Old School Otis* (takes the best
  player, waits on kickers and defenses). Every computer pick shows its reason. **Suggest a pick** shows what the
  Analyst would take for you. The mock room works like the real one: *The pick is in* card, the same player filters and
  sorts (total projected), a ⭐ queue that your autopick takes from when your clock runs out, and Players / Board /
  Rosters / Queue tabs (Rosters shows each computer team's strategy). At the end you get a report card and a simulated range of season totals for every
  team. Mocks run on your phone only: nothing is saved to the league, and a mock in progress survives a reload.
- **Playoff paths & title odds** (league menu, or the card on Standings, once the draft is done): the rest of the
  season played out 500 times from today's NFL playoff odds and projections, giving each team's title odds, likely
  final total and range, and a best case where every one of its NFL teams wins out. Tap a team to see its players
  grouped by NFL game (with byes, not-yet-set playoff games and eliminated players), and the next slate of games
  with who in the league is rooting for each side; games where two teams' players meet are tagged *Showdown*.
  These are estimates, not promises.
- **Draft recap in chat**: when the last pick is in, Mona Lisa posts the draft's report card to chat: every team's grade
  and projected points, best first, plus the steal of the draft and the biggest reach, with links to the full report
  card and the printable draft board. Posted once (again if the draft is reset and redone).
- **Weekly awards**: once every game of a week is final (at the next daily run, or sooner if anyone opens chat), Mona Lisa posts that week's
  awards there: top team, MVP, most points left on the bench, boom and bust players, lowest score, and alerts for
  teams with no players left alive (or only one) in the playoffs. Tap **Open the recap card** to see or share the
  full recap. Each week is posted once.
- **Season Wrapped** (Standings or any team page): a shareable card for each team: final rank, total against the
  league average, best and worst weeks, MVP, first pick, best late-round find, points left on the bench, moves made,
  closest rival and a season persona. Share it or save it as a picture.

## Project layout

```
src/shared/   rules.ts (roster & slots), weeks.ts (week numbering, lock times), scoring.ts, lineup.ts, draft.ts,
              waivers.ts (waiver clock), nfl.ts (NFL teams), standings.ts (NFL standings, seeds, clinch marks),
              profile.ts (team colors, logo choices, app color themes), lineup-check.ts (lineup problems),
              chat.ts (@mentions, polls, GIF links), alerts.ts (alert kinds and settings),
              outlook.ts (NFL team outlooks, games left), mock.ts (mock draft engine and computer strategies),
              paths.ts (season simulation and title odds)
src/server/   Express API: app.ts (routes), service.ts (league logic), sleeper.ts (cached Sleeper client),
              db.ts (Postgres: Neon via pg, or embedded PGlite), index.ts (local server), vercel.ts (Vercel function),
              alerts.ts + push.ts (phone alerts), media.ts (KLIPY search)
src/client/   React app (Vite): pages for create/import, join, standings, team & lineups, draft room, players, chat,
              settings, team profile; components/ (player rows, bottom sheets, toasts); styles.css (design tokens
              and layout); assets/logo.png (the app logo); public/ (favicon, home-screen icons, web manifest,
              sw.js: the service worker that shows phone alerts)
tests/        Vitest: rules, weeks, scoring, lineups, and end-to-end API tests against a fake Sleeper
scripts/      mock-sleeper.ts — fake Sleeper API for local development; build-vercel.mjs — Vercel build output
```

## Sleeper endpoints used

| Purpose | Endpoint |
| --- | --- |
| Find a user's leagues | `/v1/user/<username>`, `/v1/user/<user_id>/leagues/nfl/<season>` |
| League settings, managers, rosters | `/v1/league/<id>`, `/users`, `/rosters` |
| Players (cached daily) | `/v1/players/nfl` |
| Weekly stats | `/v1/stats/nfl/regular/<season>/<week>` and `/v1/stats/nfl/post/<season>/<1-4>` |
| Injury, depth chart and bio details | part of `/v1/players/nfl` (cached daily) |
| Trending adds and drops (cached 1 h) | `/v1/players/nfl/trending/add?lookback_hours=24` and `/drop` |
| Weekly projections (cached 3 h) | `/v1/projections/nfl/regular/<season>/<week>` and `/v1/projections/nfl/post/<season>/<1-4>` |
| NFL schedule (cached 10 min) | `/schedule/nfl/regular/<season>` and `/schedule/nfl/post/<season>` (Sleeper's root API, no `/v1`) |
| NFL game scores and team stats | `/stats/nfl/<season>/<week>?season_type=regular&position[]=DEF` (also `K`/`P` and `QB`/`RB`/`WR`/`TE`) |
| Season stats for team pages (cached 3 h) | `/stats/nfl/<season>?season_type=regular&position[]=QB…K` |
| Player photos, team logos, avatars | `sleepercdn.com` (loaded by the browser) |

ESPN news comes from ESPN's public feeds on `site.api.espn.com` (no key, but unofficial, so they could change; if
ESPN can't be reached the last copy is shown, or the app just says news isn't available). Each is cached for 30
minutes:

| Purpose | Endpoint |
| --- | --- |
| A player's ESPN Fantasy notes and stories | `/fantasy/v2/games/ffl/news/players?playerId=<espn id>` |
| A team's stories, videos and previews | `/site/v2/sports/football/nfl/news?team=<espn team id>` |
| Finding ESPN ids Sleeper doesn't have, by name (cached daily) | `/site/v2/sports/football/nfl/teams/<espn team id>/roster` |

Mona Lisa numbers postseason weeks 19 (Wild Card) to 22 (Super Bowl); `src/shared/weeks.ts` maps them to Sleeper's
postseason weeks 1–4.

### How the playoff picture is worked out

Sleeper's schedule has no scores, so each game's score is rebuilt from the players' and defenses' stat lines:
6 per touchdown (the team defense line counts all of a team's TDs), 3 per field goal and 1 per extra point
(kickers, punters and anyone else), and 2 per two-point conversion, safety and defensive two-point return (`teamPointsFromRows` in
`src/server/sleeper.ts`). It matches real final scores. Standings and seeds follow the NFL's main tiebreakers
(head-to-head, division and conference record, strength of victory and schedule, net points), simplified
(no common-games step or coin flips) in `src/shared/standings.ts`. Clinch marks are conservative: a team only gets
one when no remaining result can change it, so a mark may appear a little later than on TV.
