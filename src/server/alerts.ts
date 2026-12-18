/**
 * Phone alerts (web push) for Mona Lisa accounts: you're on the clock in the draft, your waiver
 * turn is up, a lineup problem on game day, @mentions and polls in chat.
 *
 * There's no background worker on Vercel, so alerts go out when something happens (a pick, a
 * chat message), when anyone has the league open (the draft room and league pages call
 * `draft` / `waivers` as they load), and from a daily scheduled run (`daily`). Each alert has a
 * key and is sent at most once (the alerts_sent table), however many of those see it.
 */
import { one, type DB } from './db.js';
import type { LeagueService } from './service.js';
import type { PushSender, PushTarget } from './push.js';
import { HttpError, badRequest } from './errors.js';
import { ALERT_KINDS, readAlertPrefs, type AlertKind, type AlertPayload, type AlertPrefs, type PushStatus } from '../shared/alerts.js';
import { lineupProblemsText } from '../shared/lineup-check.js';
import type { DraftState, TradeView, WaiverSummary } from '../shared/types.js';
import { readTradeMode } from '../shared/trades.js';

/** Let a send finish after the response on Vercel (Fluid compute's waitUntil), or just run locally. */
function inBackground(task: Promise<unknown>): void {
  const ctx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } } | undefined>)[
    Symbol.for('@vercel/request-context')
  ];
  const guarded = task.catch((err) => console.warn('Alert failed:', (err as Error).message));
  ctx?.get?.()?.waitUntil?.(guarded);
}

export class AlertService {
  /** The last alert key seen per league and topic, so busy polling doesn't touch the database. */
  private seen = new Map<string, string>();
  /** Sends still running (tests wait for them). */
  private pending = new Set<Promise<unknown>>();

  constructor(
    private db: DB,
    private service: LeagueService,
    private sender: PushSender | null,
    private now: () => Date,
  ) {}

  get enabled(): boolean {
    return this.sender != null;
  }

  /** Wait for alerts that are still being sent. */
  async settle(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  private background(task: Promise<unknown>): void {
    const p = task.catch((err) => console.warn('Alert failed:', (err as Error).message)).finally(() => this.pending.delete(p));
    this.pending.add(p);
    inBackground(p);
  }

  // ------------------------------------------------------------- devices & settings

  private requireSender(): PushSender {
    if (!this.sender) throw new HttpError(503, 'Phone alerts aren’t available on this server.');
    return this.sender;
  }

  async status(accountId: string, endpoint: string | null): Promise<PushStatus> {
    const sender = this.requireSender();
    const [row, devices, mine] = await Promise.all([
      one<{ alert_prefs: string | null }>(this.db, 'SELECT alert_prefs FROM accounts WHERE id = $1', [accountId]),
      this.db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM push_subscriptions WHERE account_id = $1', [accountId]),
      endpoint ? one(this.db, 'SELECT 1 FROM push_subscriptions WHERE endpoint = $1 AND account_id = $2', [endpoint, accountId]) : null,
    ]);
    return { publicKey: await sender.publicKey(), prefs: readAlertPrefs(row?.alert_prefs), devices: devices[0]?.n ?? 0, thisDevice: mine != null };
  }

  async subscribe(accountId: string, target: PushTarget): Promise<void> {
    this.requireSender();
    if (!/^https:\/\//.test(target.endpoint)) throw badRequest('That isn’t a push address.');
    // A device belongs to whoever turned alerts on there last.
    await this.db.query(
      `INSERT INTO push_subscriptions (endpoint, account_id, p256dh, auth, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET account_id = EXCLUDED.account_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [target.endpoint, accountId, target.p256dh, target.auth, this.now().toISOString()],
    );
  }

  async unsubscribe(accountId: string | null, endpoint: string): Promise<void> {
    await this.db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND ($2::text IS NULL OR account_id = $2)', [endpoint, accountId]);
  }

  async setPrefs(accountId: string, patch: Partial<AlertPrefs>): Promise<AlertPrefs> {
    const row = await one<{ alert_prefs: string | null }>(this.db, 'SELECT alert_prefs FROM accounts WHERE id = $1', [accountId]);
    const prefs = readAlertPrefs(row?.alert_prefs);
    for (const k of ALERT_KINDS) if (typeof patch[k.id] === 'boolean') prefs[k.id] = patch[k.id]!;
    await this.db.query('UPDATE accounts SET alert_prefs = $1 WHERE id = $2', [JSON.stringify(prefs), accountId]);
    return prefs;
  }

  /** "Alerts are working" on every device of the account. Returns how many got it. */
  async test(accountId: string): Promise<number> {
    const subs = await this.db.query<PushTarget>('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE account_id = $1', [accountId]);
    if (subs.length === 0) throw badRequest('Turn on alerts on this phone first.');
    const sent = await this.deliver(subs, {
      title: 'Mona Lisa alerts are on 🎨',
      body: 'You’ll hear from us when you’re on the clock, on waivers and on game day.',
      url: '/account',
      tag: 'test',
    });
    return sent;
  }

  // ------------------------------------------------------------------ sending

  /** Claim an alert key; false if it was already sent. */
  private async claim(key: string): Promise<boolean> {
    const rows = await this.db.query('INSERT INTO alerts_sent (key, at) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING RETURNING key', [
      key,
      this.now().toISOString(),
    ]);
    return rows.length > 0;
  }

  private async deliver(targets: PushTarget[], payload: AlertPayload): Promise<number> {
    const sender = this.requireSender();
    const body = JSON.stringify(payload);
    const results = await Promise.all(targets.map((t) => sender.send(t, body).catch(() => 'error' as const)));
    const gone = targets.filter((_, i) => results[i] === 'gone').map((t) => t.endpoint);
    if (gone.length) await this.db.query('DELETE FROM push_subscriptions WHERE endpoint = ANY($1::text[])', [gone]);
    return results.filter((r) => r === 'ok').length;
  }

  /** Send to the accounts that own these teams and want this kind of alert. */
  async sendToTeams(teamIds: number[], kind: AlertKind, payload: AlertPayload): Promise<number> {
    if (!this.sender || teamIds.length === 0) return 0;
    const rows = await this.db.query<PushTarget & { alert_prefs: string | null }>(
      `SELECT DISTINCT s.endpoint, s.p256dh, s.auth, a.alert_prefs
         FROM teams t
         JOIN accounts a ON a.id = t.account_id
         JOIN push_subscriptions s ON s.account_id = a.id
        WHERE t.id = ANY($1::int[])`,
      [teamIds],
    );
    const targets = rows.filter((r) => readAlertPrefs(r.alert_prefs)[kind]);
    return targets.length ? this.deliver(targets, payload) : 0;
  }

  /** Send once per key (in the background). `topic` lets busy polling skip the database. */
  private once(topic: string, key: string, send: () => Promise<unknown>): void {
    if (!this.sender || this.seen.get(topic) === key) return;
    this.seen.set(topic, key);
    this.background(
      (async () => {
        if (await this.claim(key)) await send();
      })(),
    );
  }

  // ------------------------------------------------------------------ triggers

  /** After the draft room loads or a pick is made: tell the team on the clock. */
  draft(leagueId: string, state: DraftState): void {
    if (!this.sender) return;
    const clock = state.onClock;
    if (state.status !== 'drafting' || !clock || state.paused) return;
    this.once(`draft:${leagueId}`, `draft:${leagueId}:${clock.pickNo}`, async () => {
      const league = await this.service.league(leagueId);
      const slow = state.pickSeconds != null && state.pickSeconds >= 3600;
      const due = slow && state.pickDueAt ? ` You have until ${this.clockText(state.pickDueAt)}.` : '';
      const first = clock.pickNo === 1;
      await this.sendToTeams([clock.teamId], 'draft', {
        title: first ? `${league.name}: the draft is on, and you pick first!` : `You’re on the clock in ${league.name}`,
        body: `Round ${clock.round}, pick ${clock.pickNo}.${due}`,
        url: `/l/${leagueId}/draft`,
        tag: `draft:${leagueId}`,
      });
      if (first) {
        await this.sendToTeams(
          state.order.filter((id) => id !== clock.teamId),
          'draft',
          { title: `${league.name}: the draft is on 🏈`, body: 'Come watch the picks roll in.', url: `/l/${leagueId}/draft`, tag: `draft:${leagueId}` },
        );
      }
    });
  }

  /** A trade changed: tell whoever needs to act on it, or the teams in it how it ended. */
  trade(leagueId: string, trade: TradeView): void {
    if (!this.sender) return;
    this.once(`trade:${trade.id}`, `trade:${trade.id}:${trade.status}`, async () => {
      const league = await this.service.league(leagueId);
      const teams = await this.service.teams(leagueId);
      const name = (id: number) => teams.find((t) => t.id === id)?.name ?? 'A team';
      const url = `/l/${leagueId}/trades`;
      const tag = `trade:${trade.id}`;
      const both = [trade.fromTeamId, trade.toTeamId];
      const mode = readTradeMode(league.trade_mode);
      if (trade.status === 'proposed') {
        await this.sendToTeams([trade.toTeamId], 'trades', {
          title: `Trade offer from ${name(trade.fromTeamId)}`,
          body: `${trade.give.length} for ${trade.get.length}. Take a look in ${league.name}.`,
          url,
          tag,
        });
      } else if (trade.status === 'review') {
        await this.sendToTeams([trade.fromTeamId], 'trades', {
          title: `${name(trade.toTeamId)} accepted your trade`,
          body: mode === 'vote' ? 'The league has a day to veto it.' : 'It’s waiting for the commissioner.',
          url,
          tag,
        });
        const reviewers =
          mode === 'vote'
            ? teams.filter((t) => (t.pin_hash || t.account_id) && !both.includes(t.id)).map((t) => t.id)
            : teams.filter((t) => t.is_commissioner === 1).map((t) => t.id);
        await this.sendToTeams(reviewers, 'trades', {
          title: mode === 'vote' ? `Vote on a trade in ${league.name}` : `A trade needs your OK in ${league.name}`,
          body: `${name(trade.fromTeamId)} ⇄ ${name(trade.toTeamId)}`,
          url,
          tag,
        });
      } else if (trade.status === 'done' || trade.status === 'vetoed' || trade.status === 'failed') {
        const word = trade.status === 'done' ? 'went through ✅' : trade.status === 'vetoed' ? 'was vetoed' : 'didn’t go through';
        await this.sendToTeams(both, 'trades', {
          title: `Your trade ${word}`,
          body: `${name(trade.fromTeamId)} ⇄ ${name(trade.toTeamId)}${trade.resultNote ? ` · ${trade.resultNote}` : ''}`,
          url,
          tag,
        });
      } else if (trade.status === 'declined') {
        await this.sendToTeams([trade.fromTeamId], 'trades', { title: `${name(trade.toTeamId)} declined your trade`, body: league.name, url, tag });
      }
    });
  }

  /** When a league is opened or waivers change: tell the team whose waiver turn it is. */
  waivers(leagueId: string, summary: WaiverSummary): void {
    if (!this.sender || summary.mode !== 'waivers' || !summary.open || summary.onClockTeamId == null) return;
    const teamId = summary.onClockTeamId;
    // A team can have more than one turn (rounds), so the key is the turn.
    this.once(`waivers:${leagueId}`, `waivers:${leagueId}:${summary.week}:${summary.turn}`, async () => {
      const league = await this.service.league(leagueId);
      await this.sendToTeams([teamId], 'waivers', {
        title: `Your waiver turn in ${league.name}`,
        body: 'Grab a free agent or pass. Your turn has a clock.',
        url: `/l/${leagueId}/players`,
        tag: `waivers:${leagueId}`,
      });
    });
  }

  /** A chat message: @mentioned teams (and everyone, for a poll or @league) and, if they want, everyone else. */
  chat(
    leagueId: string,
    message: { id: number; authorTeamId: number; author: string; text: string; mentions: number[] | 'all'; poll: boolean },
  ): void {
    if (!this.sender) return;
    this.background(
      (async () => {
        const [league, teams] = await Promise.all([this.service.league(leagueId), this.service.teams(leagueId)]);
        const others = teams.map((t) => t.id).filter((id) => id !== message.authorTeamId);
        const tagged = message.mentions === 'all' || message.poll ? others : others.filter((id) => (message.mentions as number[]).includes(id));
        const rest = others.filter((id) => !tagged.includes(id));
        const url = `/l/${leagueId}/chat`;
        const body = message.text.length > 140 ? `${message.text.slice(0, 137)}…` : message.text;
        if (tagged.length) {
          await this.sendToTeams(tagged, 'mentions', {
            title: message.poll ? `📊 ${message.author} started a poll in ${league.name}` : `${message.author} mentioned you in ${league.name}`,
            body,
            url,
            tag: `chat:${leagueId}:${message.id}`,
          });
        }
        if (rest.length) {
          await this.sendToTeams(rest, 'chat', { title: `${message.author} · ${league.name}`, body, url, tag: `chat:${leagueId}` });
        }
      })(),
    );
  }

  /**
   * The daily run (a Vercel cron): starts scheduled drafts and makes overdue autopicks
   * (which alerts the next team), moves waivers along, reminds about drafts happening today,
   * and sends game-day lineup checks.
   */
  async daily(): Promise<{ leagues: number; lineupAlerts: number }> {
    const now = this.now().getTime();
    const season = this.now().getUTCMonth() < 6 ? this.now().getUTCFullYear() - 1 : this.now().getUTCFullYear();
    const leagues = await this.db.query<{ id: string; draft_status: string; draft_at: string | null }>(
      'SELECT id, draft_status, draft_at FROM leagues WHERE season >= $1',
      [season],
    );
    let lineupAlerts = 0;
    for (const l of leagues) {
      try {
        if (l.draft_status === 'pre' && l.draft_at) {
          const at = Date.parse(l.draft_at);
          if (at > now && at - now < 26 * 3_600_000) await this.draftDay(l.id, l.draft_at);
        }
        if (l.draft_status !== 'pre' || (l.draft_at && Date.parse(l.draft_at) <= now)) {
          this.draft(l.id, await this.service.draftState(l.id));
        }
        if (l.draft_status === 'complete') {
          await this.service.settleTrades(l.id);
          this.waivers(l.id, await this.service.waiverSummary(await this.service.league(l.id)));
          lineupAlerts += await this.lineups(l.id);
        }
      } catch (err) {
        console.warn(`Daily alerts for ${l.id} failed:`, (err as Error).message);
      }
    }
    await this.settle();
    // Forget sent-alert keys after two months.
    await this.db.query('DELETE FROM alerts_sent WHERE at < $1', [new Date(now - 60 * 86_400_000).toISOString()]);
    return { leagues: leagues.length, lineupAlerts };
  }

  private async draftDay(leagueId: string, draftAt: string): Promise<void> {
    if (!(await this.claim(`draftday:${leagueId}:${draftAt}`))) return;
    const [league, teams] = await Promise.all([this.service.league(leagueId), this.service.teams(leagueId)]);
    await this.sendToTeams(
      teams.map((t) => t.id),
      'draft',
      {
        title: `Draft day in ${league.name} 🎨`,
        body: `The draft starts at ${this.clockText(draftAt, league)}. Have your list ready.`,
        url: `/l/${leagueId}/draft`,
        tag: `draft:${leagueId}`,
      },
    );
  }

  /** Lineup checks for teams with a real problem, when the week's next game is within a day. */
  async lineups(leagueId: string): Promise<number> {
    const check = await this.service.lineupCheck(leagueId);
    if (!check || check.nextKickoff == null) return 0;
    const now = this.now().getTime();
    if (check.nextKickoff - now > 30 * 3_600_000 || check.nextKickoff < now) return 0;
    const league = await this.service.league(leagueId);
    const day = new Date(check.nextKickoff).toISOString().slice(0, 10);
    let sent = 0;
    for (const t of check.teams) {
      const real = t.problems.filter((p) => p.severity === 'high');
      if (real.length === 0) continue;
      if (!(await this.claim(`lineup:${t.teamId}:${check.week}:${day}`))) continue;
      const swap = real.find((p) => p.swapName)?.swapName;
      sent += await this.sendToTeams([t.teamId], 'lineup', {
        title: `Lineup check: ${check.label} kicks off ${this.clockText(new Date(check.nextKickoff).toISOString(), league)}`,
        body: lineupProblemsText(real) + (swap ? `. ${swap} is ready on your bench.` : '.'),
        url: `/l/${leagueId}/team/${t.teamId}`,
        tag: `lineup:${leagueId}`,
      });
    }
    return sent;
  }

  /** "Sun 1:00 PM ET" in the league's time zone (its waiver time zone). */
  private clockText(iso: string, league?: Parameters<LeagueService['waiverSettings']>[0]): string {
    const tz = league ? this.service.waiverSettings(league).timeZone : 'America/New_York';
    const date = new Date(iso);
    const sameDay =
      new Intl.DateTimeFormat('en-US', { timeZone: tz, dateStyle: 'short' }).format(date) ===
      new Intl.DateTimeFormat('en-US', { timeZone: tz, dateStyle: 'short' }).format(this.now());
    return new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: sameDay ? undefined : 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date);
  }
}
