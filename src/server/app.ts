import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import type { DB } from './db.js';
import { SleeperClient, SleeperError } from './sleeper.js';
import type { EspnClient } from './espn.js';
import { isEmoji } from '../shared/profile.js';
import { LeagueService } from './service.js';
import { HttpError, badRequest, forbidden, notFound, unauthorized } from './errors.js';
import {
  LoginThrottle,
  sessionAccountId,
  sessionLeagueIds,
  sessionPinTeamIds,
  sessionTeamId,
  signInAccount,
  signInTeam,
  signOutEverywhereHere,
  signOutLeague,
} from './auth.js';
import { AccountService } from './accounts.js';
import { twilioVerifyFromEnv, type SmsVerifier } from './sms.js';
import { webPushSender, type PushSender } from './push.js';
import { AlertService } from './alerts.js';
import { KLIPY_KINDS, klipyCustomerId, klipyFromEnv, type MediaSearch } from './media.js';
import { ALERT_KINDS } from '../shared/alerts.js';
import { mentionsAsText } from '../shared/chat.js';
import { PHONE_HINT, accountPinProblem, maskPhone, normalizePhone, usernameKey, usernameProblem } from '../shared/account.js';
import { MAX_BENCH_SLOTS, MAX_TEAMS, MIN_TEAMS, STARTER_SLOTS, defaultBenchSlots } from '../shared/rules.js';
import { DEFAULT_START_WEEK, FINAL_WEEK, FIRST_WEEK, currentSeason, startWeekOptions } from '../shared/weeks.js';
import { DEFAULT_SCORING_PRESET, SCORING_PRESETS } from '../shared/scoring.js';
import { WAIVER_TIME_ZONES } from '../shared/waivers.js';
import { MAX_WAIVER_CLAIMS } from '../shared/types.js';

export interface AppOptions {
  db: DB;
  sleeper: SleeperClient;
  /** ESPN headlines; defaults to ESPN's public feeds. */
  espn?: EspnClient;
  now?: () => Date;
  secureCookies?: boolean;
  clientDir?: string | null;
  /** Texted codes for PIN resets; defaults to Twilio Verify when its variables are set, else off. */
  sms?: SmsVerifier | null;
  /** Phone alerts; defaults to web push with keys kept in the database. null = off. */
  push?: PushSender | null;
  /** GIF, meme and clip search for chat; defaults to KLIPY when KLIPY_API_KEY is set, else off. */
  gifs?: MediaSearch | null;
  /** Protects the daily alerts run (Vercel sends it as a bearer token). Defaults to CRON_SECRET. */
  cronSecret?: string | null;
}

const pin = z.string().trim().min(4, 'PIN must be at least 4 characters.').max(64);
const checkWith = (problem: (v: string) => string | null) =>
  z.string().superRefine((v, ctx) => {
    const msg = problem(v);
    if (msg) ctx.addIssue({ code: 'custom', message: msg });
  });
const newUsername = checkWith(usernameProblem).transform((v) => v.trim());
const accountPin = checkWith(accountPinProblem);
const loginName = z.string({ error: 'Enter your username.' }).trim().min(1, 'Enter your username.').max(40);
const enteredPin = z.string({ error: 'Enter your PIN.' }).min(1, 'Enter your PIN.').max(64);
const phoneText = z.string().max(30).nullable().optional();
const teamIds = z.array(z.number().int()).max(50);
const shortText = (label: string) => z.string().trim().min(1, `${label} is required.`).max(60);
const week = z.number().int().min(FIRST_WEEK).max(FINAL_WEEK);
const presetKey = z.enum(Object.keys(SCORING_PRESETS) as [keyof typeof SCORING_PRESETS, ...(keyof typeof SCORING_PRESETS)[]]);

const hour = z.number().int().min(0).max(23);
const waiverPatch = z
  .object({
    mode: z.enum(['waivers', 'open']),
    hoursPerTurn: z.number().int().min(1).max(48),
    dayStartHour: hour,
    dayEndHour: z.number().int().min(1).max(24),
    timeZone: z.enum(WAIVER_TIME_ZONES.map((z) => z.id) as [string, ...string[]]),
    openDay: z.number().int().min(0).max(6),
    openHour: hour,
    rounds: z.number().int().min(1).max(5),
  })
  .partial();

const createLeagueBody = z.object({
  name: shortText('League name'),
  season: z.number().int().min(2018).max(2100),
  startWeek: week.default(DEFAULT_START_WEEK),
  maxTeams: z.number().int().min(MIN_TEAMS).max(MAX_TEAMS).default(MAX_TEAMS),
  benchSlots: z.number().int().min(0).max(MAX_BENCH_SLOTS).nullable().optional(),
  allowFreeAgency: z.boolean().default(true),
  scoringPreset: presetKey.optional(),
  sleeperLeagueId: z.string().trim().regex(/^\d+$/, 'Sleeper league IDs are numbers.').nullable().optional(),
  importMembers: z.boolean().optional(),
  importRosters: z.boolean().optional(),
  mySleeperUserId: z.string().nullable().optional(),
  team: z.object({ name: shortText('Team name'), managerName: shortText('Your name'), pin: pin.optional() }),
});

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const msg = result.error.issues.map((i) => i.message).join(' ');
    throw badRequest(msg || 'Invalid request.');
  }
  return result.data;
}

function intParam(value: string | undefined, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n)) throw badRequest(`Invalid ${label}.`);
  return n;
}

export function createApp(opts: AppOptions) {
  const { db, sleeper } = opts;
  const now = opts.now ?? (() => new Date());
  const service = new LeagueService(db, sleeper, now, opts.espn);
  const throttle = new LoginThrottle(db);
  // Texted codes: 3 in 15 minutes and 10 a day per account.
  const smsThrottle = new LoginThrottle(db, [
    { max: 3, windowMs: 15 * 60_000 },
    { max: 10, windowMs: 24 * 3_600_000 },
  ]);
  const accounts = new AccountService(db, service);
  const sms = opts.sms === undefined ? twilioVerifyFromEnv() : opts.sms;
  const secure = opts.secureCookies ?? false;
  const alerts = new AlertService(db, service, opts.push === undefined ? webPushSender(db) : opts.push, now);
  service.onClaims = (leagueId, teamId, result) => alerts.claims(leagueId, teamId, result);
  const gifs = opts.gifs === undefined ? klipyFromEnv() : opts.gifs;
  const cronSecret = opts.cronSecret === undefined ? (process.env.CRON_SECRET ?? null) : opts.cronSecret;

  const app = express();
  app.disable('x-powered-by');
  // Team photos are resized on the phone first; everything else is small.
  const smallJson = express.json({ limit: '100kb' });
  const photoJson = express.json({ limit: '600kb' });
  app.use((req, res, next) =>
    ((req.method === 'PUT' && req.path.endsWith('/photo')) || (req.method === 'POST' && (req.path.endsWith('/chat/meme') || /\/dms\/\d+$/.test(req.path))) ? photoJson : smallJson)(req, res, next),
  );
  app.use(cookieParser());

  const api = express.Router();

  const myTeam = (req: Request, leagueId: string) => sessionTeamId(db, req, leagueId);
  const actorFor = async (req: Request, leagueId: string) => service.actor(leagueId, await myTeam(req, leagueId));
  const requireMember = async (req: Request, leagueId: string) => {
    const actor = await actorFor(req, leagueId);
    if (actor.teamId == null) throw unauthorized();
    return actor;
  };
  const detail = async (req: Request, leagueId: string) => {
    const d = await service.leagueDetail(leagueId, await myTeam(req, leagueId));
    alerts.waivers(leagueId, d.waivers);
    // A waiver turn that started (or timed out) while nobody was in the chat.
    if (d.waivers.mode === 'waivers' && (d.waivers.open || d.waivers.week != null)) await service.postWaiverTurn(leagueId).catch(() => {});
    // A scheduled draft that started (or is about to) while nobody was in the draft room.
    if (d.draftStatus === 'pre') alerts.draftSoon(leagueId, d.draftAt);
    if (d.draftStatus === 'drafting') void service.draftState(leagueId).then((state) => alerts.draft(leagueId, state)).catch(() => {});
    return d;
  };
  /** The draft board, and the "draft is on" alert when it has just started. */
  const draftOut = async (leagueId: string) => {
    const state = await service.draftState(leagueId);
    alerts.draft(leagueId, state);
    // The last pick is in: the draft recap goes up in chat (once).
    if (state.status === 'complete') await service.postDraftRecap(leagueId).catch(() => false);
    return state;
  };
  /** The waiver board, and an alert for whoever's turn it is. */
  const waiversOut = async (leagueId: string) => {
    const state = await service.waiverState(leagueId);
    const p = state.period;
    if (p) {
      alerts.waivers(leagueId, {
        mode: state.mode,
        open: p.closedAt == null,
        week: p.week,
        onClockTeamId: p.onClockTeamId,
        turn: p.closedAt == null ? p.turn : null,
        nextOpenAt: state.nextOpenAt,
      });
    }
    return state;
  };

  // ------------------------------------------------------------------ meta

  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  api.get('/meta', (_req, res) => {
    const bench: Record<number, number> = {};
    for (let n = MIN_TEAMS; n <= MAX_TEAMS; n++) bench[n] = defaultBenchSlots(n);
    res.json({
      starterSlots: STARTER_SLOTS,
      startWeeks: startWeekOptions(),
      defaultStartWeek: DEFAULT_START_WEEK,
      minTeams: MIN_TEAMS,
      maxTeams: MAX_TEAMS,
      maxBenchSlots: MAX_BENCH_SLOTS,
      defaultBenchByTeams: bench,
      scoringPresets: Object.entries(SCORING_PRESETS).map(([key, p]) => ({ key, label: p.label })),
      defaultScoringPreset: DEFAULT_SCORING_PRESET,
      currentSeason: currentSeason(now()),
    });
  });

  // --------------------------------------------------------------- sleeper

  api.get('/sleeper/leagues', async (req, res) => {
    const username = String(req.query.username ?? '').trim();
    if (!username) throw badRequest('Enter a Sleeper username.');
    const season = req.query.season ? intParam(String(req.query.season), 'season') : currentSeason(now());
    const user = await sleeper.getUser(username);
    if (!user) throw notFound(`No Sleeper user named “${username}”.`);
    const leagues = await sleeper.getUserLeagues(user.user_id, season);
    res.json({
      user: { userId: user.user_id, username: user.username, displayName: user.display_name, avatar: user.avatar },
      season,
      leagues,
    });
  });

  api.get('/sleeper/league/:leagueId', async (req, res) => {
    const id = String(req.params.leagueId);
    if (!/^\d+$/.test(id)) throw badRequest('Sleeper league IDs are numbers.');
    res.json(await sleeper.getLeaguePreview(id));
  });

  // --------------------------------------------------------------- leagues

  api.post('/leagues', async (req, res) => {
    const body = parse(createLeagueBody, req.body);
    const accountId = await sessionAccountId(db, req);
    const { leagueId, teamId } = await service.createLeague(body, accountId);
    if (!accountId) await signInTeam(db, req, res, teamId, secure);
    res.status(201).json({ leagueId, teamId });
  });

  api.get('/leagues/mine', async (req, res) => {
    const ids = await sessionLeagueIds(db, req);
    const leagues = await Promise.all(
      ids.map(async (id) => {
        try {
          const l = await service.league(id);
          const teamId = await myTeam(req, id);
          const team = teamId != null ? service.toTeamSummary(await service.team(id, teamId)) : null;
          return { id: l.id, name: l.name, season: l.season, startWeek: l.start_week, teamName: team?.name ?? null, team };
        } catch {
          return null; // One league that can't load shouldn't hide the others.
        }
      }),
    );
    res.json({ leagues: leagues.filter((l) => l != null) });
  });

  /** One league at a glance for the home page tile: your place, total and this week. */
  api.get('/leagues/:id/glance', async (req, res) => {
    res.json(await service.glance(req.params.id, await myTeam(req, req.params.id)));
  });

  // Mona Lisa leagues with a team linked to this Sleeper user (imported leagues), to sign in from any device.
  api.get('/leagues/find', async (req, res) => {
    const username = parse(
      z.string({ error: 'Enter your Sleeper username.' }).trim().min(1, 'Enter your Sleeper username.').max(40),
      req.query.username,
    );
    res.json(await service.leaguesForSleeperUser(username));
  });

  api.get('/leagues/:id', async (req, res) => {
    res.json(await detail(req, req.params.id));
  });

  api.patch('/leagues/:id', async (req, res) => {
    const body = parse(
      z.object({
        name: shortText('League name').optional(),
        startWeek: week.optional(),
        maxTeams: z.number().int().min(MIN_TEAMS).max(MAX_TEAMS).optional(),
        benchSlots: z.number().int().min(0).max(MAX_BENCH_SLOTS).nullable().optional(),
        allowFreeAgency: z.boolean().optional(),
        waivers: waiverPatch.optional(),
        lockMode: z.enum(['game', 'week']).optional(),
        tradeMode: z.enum(['off', 'open', 'commissioner', 'vote']).optional(),
      }),
      req.body,
    );
    await service.updateSettings(req.params.id, await actorFor(req, req.params.id), body);
    res.json(await detail(req, req.params.id));
  });

  api.put('/leagues/:id/locks', async (req, res) => {
    const body = parse(
      z.object({ locks: z.array(z.object({ week, lockAt: z.string().nullable() })).min(1) }),
      req.body,
    );
    await service.setLockTimes(req.params.id, await actorFor(req, req.params.id), body.locks);
    res.json(await detail(req, req.params.id));
  });

  api.post('/leagues/:id/scoring', async (req, res) => {
    const body = parse(
      z.object({ preset: presetKey.optional(), sleeperLeagueId: z.string().regex(/^\d+$/).optional() }),
      req.body,
    );
    const actor = await actorFor(req, req.params.id);
    if (body.preset) await service.setScoringPreset(req.params.id, actor, body.preset);
    else await service.syncScoringFromSleeper(req.params.id, actor, body.sleeperLeagueId);
    res.json(await detail(req, req.params.id));
  });

  api.post('/leagues/:id/rosters/import-sleeper', async (req, res) => {
    const actor = await actorFor(req, req.params.id);
    if (!actor.isCommissioner) throw new HttpError(403, 'Only the commissioner can do that.');
    res.json(await service.importSleeperRosters(req.params.id));
  });

  // ------------------------------------------------------- joining & login

  api.get('/join/:code', async (req, res) => {
    res.json(await service.joinInfo(req.params.code));
  });

  api.post('/join/:code', async (req, res) => {
    const body = parse(
      z.object({
        claimTeamId: z.number().int().nullable().optional(),
        teamName: z.string().trim().max(60).optional(),
        managerName: z.string().trim().max(60).optional(),
        pin: pin.optional(),
      }),
      req.body,
    );
    const accountId = await sessionAccountId(db, req);
    const { leagueId, teamId } = await service.join(req.params.code, body, accountId);
    alerts.joined(leagueId, teamId);
    if (!accountId) await signInTeam(db, req, res, teamId, secure);
    res.status(201).json({ leagueId, teamId });
  });

  /** Claim an unclaimed team from inside the league (same as "This is me" on the invite page). Needs an account. */
  api.post('/leagues/:id/claim', async (req, res) => {
    const body = parse(z.object({ teamId: z.number().int() }), req.body);
    const accountId = await sessionAccountId(db, req);
    if (!accountId) throw unauthorized('Sign in to your Mona Lisa account first.');
    const league = await service.league(req.params.id);
    const joined = await service.join(league.invite_code, { claimTeamId: body.teamId }, accountId);
    alerts.joined(joined.leagueId, joined.teamId);
    res.json(joined);
  });

  api.post('/leagues/:id/login', async (req, res) => {
    const body = parse(z.object({ teamId: z.number().int(), pin }), req.body);
    const key = `${req.params.id}:${body.teamId}`;
    if (await throttle.blocked(key)) throw new HttpError(429, 'Too many wrong PINs. Try again in a few minutes.');
    if (!(await service.checkPin(req.params.id, body.teamId, body.pin))) {
      await throttle.fail(key);
      throw unauthorized('Wrong PIN.');
    }
    await throttle.reset(key);
    // Signed in to an account: the team joins it (its team PIN is retired).
    const accountId = await sessionAccountId(db, req);
    if (accountId) {
      await accounts.linkTeam(accountId, body.teamId);
      res.json({ teamId: body.teamId, linked: true });
      return;
    }
    await signInTeam(db, req, res, body.teamId, secure);
    res.json({ teamId: body.teamId, linked: false });
  });

  api.post('/leagues/:id/logout', async (req, res) => {
    await signOutLeague(db, req, req.params.id);
    res.json({ ok: true });
  });

  // --------------------------------------------------------------- accounts

  const requireAccount = async (req: Request) => accounts.require(await sessionAccountId(db, req));
  const accountView = async (req: Request) => accounts.view(await sessionAccountId(db, req), await sessionPinTeamIds(db, req), sms != null);
  const phoneInput = (raw: string | null | undefined): string | null => {
    if (raw == null || !raw.trim()) return null;
    const phone = normalizePhone(raw);
    if (!phone) throw badRequest(PHONE_HINT);
    return phone;
  };
  const pinKey = (username: string) => `acct:${usernameKey(username)}`;
  const codeKey = (username: string) => `code:${usernameKey(username)}`;
  const smsKey = (username: string) => `sms:${usernameKey(username)}`;
  const tooManyPins = () => new HttpError(429, 'Too many wrong PINs. Wait a while and try again, or reset your PIN.');
  const smsSender = (): SmsVerifier => {
    if (!sms) {
      throw new HttpError(
        503,
        'PIN resets by text aren’t switched on yet. Ask your commissioner to unlink your team, then claim it again with a new account.',
      );
    }
    return sms;
  };
  const sendCode = async (username: string, phone: string) => {
    const sender = smsSender();
    if (await smsThrottle.blocked(smsKey(username))) throw new HttpError(429, 'Too many codes. Try again later.');
    await smsThrottle.fail(smsKey(username));
    await sender.send(phone);
    return { sentTo: maskPhone(phone) };
  };

  api.get('/account', async (req, res) => {
    res.json(await accountView(req));
  });

  api.post('/account/signup', async (req, res) => {
    const body = parse(
      z.object({ username: newUsername, pin: accountPin, phone: phoneText, linkTeamIds: teamIds.optional() }),
      req.body,
    );
    const phone = phoneInput(body.phone);
    const pinTeams = await sessionPinTeamIds(db, req);
    const account = await accounts.create({ username: body.username, pin: body.pin, phone });
    await signInAccount(db, req, res, account.id, secure);
    await accounts.linkTeams(account.id, (body.linkTeamIds ?? []).filter((id) => pinTeams.includes(id)));
    res.status(201).json(await accounts.view(account.id, pinTeams, sms != null));
  });

  api.post('/account/login', async (req, res) => {
    const body = parse(z.object({ username: loginName, pin: enteredPin, linkTeamIds: teamIds.optional() }), req.body);
    const key = pinKey(body.username);
    if (await throttle.blocked(key)) throw tooManyPins();
    const account = await accounts.login(body.username, body.pin);
    if (!account) {
      await throttle.fail(key);
      throw unauthorized('Wrong username or PIN.');
    }
    await throttle.reset(key);
    const pinTeams = await sessionPinTeamIds(db, req);
    await signInAccount(db, req, res, account.id, secure);
    await accounts.linkTeams(account.id, (body.linkTeamIds ?? []).filter((id) => pinTeams.includes(id)));
    res.json(await accounts.view(account.id, pinTeams, sms != null));
  });

  api.post('/account/logout', async (req, res) => {
    await signOutEverywhereHere(db, req, res, secure);
    res.json({ ok: true });
  });

  // Change the username, PIN or phone; always needs the current PIN.
  api.patch('/account', async (req, res) => {
    const body = parse(
      z.object({ currentPin: enteredPin, username: newUsername.optional(), pin: accountPin.optional(), phone: phoneText }),
      req.body,
    );
    const account = await requireAccount(req);
    const key = pinKey(account.username);
    if (await throttle.blocked(key)) throw tooManyPins();
    if (!accounts.pinMatches(account, body.currentPin)) {
      await throttle.fail(key);
      throw unauthorized('That isn’t your current PIN.');
    }
    await throttle.reset(key);
    await accounts.update(account, {
      username: body.username,
      pin: body.pin,
      phone: body.phone === undefined ? undefined : phoneInput(body.phone),
    });
    res.json(await accountView(req));
  });

  // Add teams this browser is signed in to by team PIN.
  api.post('/account/link', async (req, res) => {
    const body = parse(z.object({ teamIds: teamIds.min(1) }), req.body);
    const account = await requireAccount(req);
    const pinTeams = await sessionPinTeamIds(db, req);
    await accounts.linkTeams(account.id, body.teamIds.filter((id) => pinTeams.includes(id)));
    res.json(await accountView(req));
  });

  // Check the account's phone: text a code, then enter it.
  api.post('/account/phone/send', async (req, res) => {
    const account = await requireAccount(req);
    if (!account.phone) throw badRequest('Add a phone number first.');
    res.json(await sendCode(account.username, account.phone));
  });

  api.post('/account/phone/confirm', async (req, res) => {
    const body = parse(z.object({ code: z.string().trim().regex(/^\d{4,10}$/, 'Enter the code from the text.') }), req.body);
    const account = await requireAccount(req);
    if (!account.phone) throw badRequest('Add a phone number first.');
    if (!(await smsSender().check(account.phone, body.code))) {
      throw badRequest('That code didn’t match. Check the text, or send a new code.');
    }
    await accounts.markPhoneVerified(account);
    res.json(await accountView(req));
  });

  // Forgot the PIN: text a code to the account's phone, then set a new PIN with it.
  api.post('/account/recover', async (req, res) => {
    const body = parse(z.object({ username: loginName }), req.body);
    smsSender();
    const account = await accounts.byUsername(body.username);
    if (!account) throw notFound('No account has that username.');
    res.json(await sendCode(account.username, accounts.requirePhone(account)));
  });

  api.post('/account/recover/confirm', async (req, res) => {
    const body = parse(
      z.object({
        username: loginName,
        code: z.string().trim().regex(/^\d{4,10}$/, 'Enter the code from the text.'),
        pin: accountPin,
      }),
      req.body,
    );
    const sender = smsSender();
    const account = await accounts.byUsername(body.username);
    if (!account) throw notFound('No account has that username.');
    const phone = accounts.requirePhone(account);
    const key = codeKey(account.username);
    if (await throttle.blocked(key)) throw new HttpError(429, 'Too many wrong codes. Try again later.');
    if (!(await sender.check(phone, body.code))) {
      await throttle.fail(key);
      throw badRequest('That code didn’t match. Check the text, or send a new code.');
    }
    await accounts.resetPin(account, body.pin);
    await throttle.reset(key);
    await throttle.reset(pinKey(account.username));
    // A reset signs the account out everywhere else, in case someone else had it open.
    const pinTeams = await sessionPinTeamIds(db, req);
    await db.query('DELETE FROM sessions WHERE account_id = $1', [account.id]);
    await signInAccount(db, req, res, account.id, secure);
    res.json(await accounts.view(account.id, pinTeams, true));
  });

  // ------------------------------------------------------------------ teams

  api.get('/leagues/:id/teams/:teamId', async (req, res) => {
    const teamId = intParam(req.params.teamId, 'team');
    res.json(await service.teamDetail(req.params.id, teamId, await actorFor(req, req.params.id)));
  });

  api.patch('/leagues/:id/teams/:teamId', async (req, res) => {
    const body = parse(
      z.object({
        name: shortText('Team name').optional(),
        managerName: shortText('Your name').optional(),
        pin: pin.optional(),
        logo: z
          .discriminatedUnion('kind', [
            z.object({ kind: z.enum(['auto', 'initials', 'sleeper', 'photo']) }),
            z.object({ kind: z.literal('emoji'), emoji: z.string().refine(isEmoji, 'Pick a single emoji for the logo.') }),
          ])
          .optional(),
        color: z.string().max(20).nullable().optional(),
        motto: z.string().trim().max(80, 'Keep the motto to 80 characters.').nullable().optional(),
      }),
      req.body,
    );
    await service.updateTeam(req.params.id, await requireMember(req, req.params.id), intParam(req.params.teamId, 'team'), body);
    res.json({ ok: true });
  });

  api.put('/leagues/:id/teams/:teamId/photo', async (req, res) => {
    const body = parse(z.object({ data: z.string().min(20).max(600_000) }), req.body);
    await service.setTeamPhoto(req.params.id, await requireMember(req, req.params.id), intParam(req.params.teamId, 'team'), body.data);
    res.json({ ok: true });
  });

  api.delete('/leagues/:id/teams/:teamId/photo', async (req, res) => {
    await service.removeTeamPhoto(req.params.id, await requireMember(req, req.params.id), intParam(req.params.teamId, 'team'));
    res.json({ ok: true });
  });

  api.get('/leagues/:id/teams/:teamId/photo', async (req, res) => {
    const photo = await service.teamPhoto(req.params.id, intParam(req.params.teamId, 'team'));
    res.setHeader('content-type', photo.mime);
    res.setHeader('x-content-type-options', 'nosniff');
    // The URL changes whenever the photo does (?v=...), so it can be cached for good.
    res.setHeader('cache-control', 'public, max-age=31536000, immutable');
    res.end(photo.bytes);
  });

  api.post('/leagues/:id/teams', async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().trim().max(60).optional(),
        managerName: z.string().trim().max(60).optional(),
        fill: z.boolean().optional(),
      }),
      req.body,
    );
    const teamIds = await service.addTeams(req.params.id, await requireMember(req, req.params.id), body);
    res.status(201).json({ teamIds });
  });

  api.post('/leagues/:id/teams/:teamId/assign', async (req, res) => {
    const body = parse(z.object({ username: loginName }), req.body);
    const actor = await requireMember(req, req.params.id);
    const account = await accounts.byUsername(body.username);
    if (!account) throw notFound(`No Mona Lisa account is named “${body.username}”. Ask them to make one first, then try again.`);
    await service.assignTeam(req.params.id, actor, intParam(req.params.teamId, 'team'), account);
    res.json({ ok: true });
  });

  api.post('/leagues/:id/teams/:teamId/release', async (req, res) => {
    await service.releaseTeam(req.params.id, await requireMember(req, req.params.id), intParam(req.params.teamId, 'team'));
    res.json({ ok: true });
  });

  api.post('/leagues/:id/teams/:teamId/co-commissioner', async (req, res) => {
    const body = parse(z.object({ on: z.boolean() }), req.body);
    await service.setCoCommissioner(req.params.id, await requireMember(req, req.params.id), intParam(req.params.teamId, 'team'), body.on);
    res.json({ ok: true });
  });

  api.delete('/leagues/:id/teams/:teamId', async (req, res) => {
    await service.removeTeam(req.params.id, await requireMember(req, req.params.id), intParam(req.params.teamId, 'team'));
    res.json({ ok: true });
  });

  api.put('/leagues/:id/teams/:teamId/lineup/:week', async (req, res) => {
    const body = parse(z.object({ slots: z.array(z.string().nullable()) }), req.body);
    const teamId = intParam(req.params.teamId, 'team');
    const actor = await requireMember(req, req.params.id);
    await service.setLineup(req.params.id, actor, teamId, intParam(req.params.week, 'week'), body.slots);
    res.json(await service.teamDetail(req.params.id, teamId, actor));
  });

  // ------------------------------------------------------------------ draft

  api.get('/leagues/:id/draft', async (req, res) => {
    // `here=1`: the draft room is open on screen, so this manager is in the room.
    if (req.query.here === '1') {
      const teamId = await myTeam(req, req.params.id);
      if (teamId != null) await service.markDraftPresence(req.params.id, teamId);
    }
    res.json(await draftOut(req.params.id));
  });

  // ------------------------------------------------------------------ history

  const historyBody = z.object({
    season: z.number().int().min(1920).max(2100),
    champion: z.string().trim().min(1, 'Who won?').max(60),
    championManager: z.string().max(60).nullable().default(null),
    points: z.number().min(0).max(100000).nullable().default(null),
    runnerUp: z.string().max(60).nullable().default(null),
    topScorer: z.string().max(60).nullable().default(null),
    topScorerPoints: z.number().min(0).max(100000).nullable().default(null),
    note: z.string().max(200).nullable().default(null),
  });
  api.get('/leagues/:id/history', async (req, res) => {
    res.json(await service.history(req.params.id, await actorFor(req, req.params.id)));
  });
  api.post('/leagues/:id/history', async (req, res) => {
    const body = parse(historyBody, req.body);
    await service.addHistory(req.params.id, await actorFor(req, req.params.id), body);
    res.status(201).json(await service.history(req.params.id, await actorFor(req, req.params.id)));
  });
  api.put('/leagues/:id/history/:entryId', async (req, res) => {
    const body = parse(historyBody, req.body);
    const actor = await actorFor(req, req.params.id);
    await service.updateHistory(req.params.id, actor, intParam(req.params.entryId, 'entry'), body);
    res.json(await service.history(req.params.id, actor));
  });
  api.delete('/leagues/:id/history/:entryId', async (req, res) => {
    const actor = await actorFor(req, req.params.id);
    await service.deleteHistory(req.params.id, actor, intParam(req.params.entryId, 'entry'));
    res.json(await service.history(req.params.id, actor));
  });
  // Start next season (same teams and settings, a fresh draft).
  api.post('/leagues/:id/renew', async (req, res) => {
    const actor = await requireMember(req, req.params.id);
    const options = parse(
      z.object({
        teamIds: z.array(z.number().int()).max(50).optional(),
        order: z.enum(['reverse', 'winner', 'random', 'later']).optional(),
      }),
      req.body ?? {},
    );
    const out = await service.renewLeague(req.params.id, actor, options);
    alerts.nextSeason(req.params.id, out.leagueId, out.teamIds);
    if (!(await sessionAccountId(db, req))) await signInTeam(db, req, res, out.teamId, secure);
    res.status(201).json(out);
  });

  // ------------------------------------------------------------------ trades

  api.get('/leagues/:id/trades', async (req, res) => {
    const actor = await actorFor(req, req.params.id);
    const out = await service.trades(req.params.id, actor);
    // Trades that went through when the league's veto window closed: tell the teams.
    const recent = now().getTime() - 2 * 86_400_000;
    for (const t of out.trades) if (t.closedAt && Date.parse(t.closedAt) > recent) alerts.trade(req.params.id, t);
    res.json(out);
  });
  api.post('/leagues/:id/trades', async (req, res) => {
    const body = parse(
      z.object({
        fromTeamId: z.number().int().optional(),
        toTeamId: z.number().int(),
        give: z.array(z.string().max(32)).max(10),
        get: z.array(z.string().max(32)).max(10),
        note: z.string().max(500).nullable().optional(),
      }),
      req.body,
    );
    const actor = await requireMember(req, req.params.id);
    const trade = await service.proposeTrade(req.params.id, actor, body);
    alerts.trade(req.params.id, trade);
    res.status(201).json(trade);
  });
  api.post('/leagues/:id/trades/:tradeId/:act', async (req, res) => {
    const act = req.params.act;
    const tradeId = intParam(req.params.tradeId, 'trade');
    const actor = await requireMember(req, req.params.id);
    const id = req.params.id;
    const trade =
      act === 'accept' || act === 'decline'
        ? await service.respondTrade(id, actor, tradeId, act === 'accept')
        : act === 'cancel'
          ? await service.cancelTrade(id, actor, tradeId)
          : act === 'approve' || act === 'veto'
            ? await service.reviewTrade(id, actor, tradeId, act === 'approve')
            : act === 'vote'
              ? await service.voteTrade(id, actor, tradeId, parse(z.object({ veto: z.boolean() }), req.body).veto)
              : null;
    if (!trade) throw notFound();
    alerts.trade(id, trade);
    res.json(trade);
  });

  api.get('/leagues/:id/draft/report', async (req, res) => {
    res.json(await service.draftReport(req.params.id));
  });

  // A manager's draft queue (the commissioner can see and set any team's with ?team=).
  const queueTeam = async (req: Request) => {
    const actor = await requireMember(req, req.params.id as string);
    const teamId = req.query.team ? intParam(String(req.query.team), 'team') : actor.teamId;
    if (teamId == null) throw forbidden('Sign in to your team first.');
    return { actor, teamId };
  };
  // A mock draft's player pool (the mock runs in the browser; nothing is saved).
  api.get('/leagues/:id/mock', async (req, res) => {
    await requireMember(req, req.params.id);
    res.json(await service.mockPool(req.params.id));
  });

  api.get('/leagues/:id/draft/queue', async (req, res) => {
    const { actor, teamId } = await queueTeam(req);
    if (teamId !== actor.teamId && !actor.isCommissioner) throw forbidden();
    res.json(await service.draftQueue(req.params.id, teamId));
  });
  api.put('/leagues/:id/draft/queue', async (req, res) => {
    const body = parse(z.object({ playerIds: z.array(z.string().max(32)).max(200) }), req.body);
    const { actor, teamId } = await queueTeam(req);
    res.json(await service.setDraftQueue(req.params.id, actor, teamId, body.playerIds));
  });

  api.post('/leagues/:id/draft/order', async (req, res) => {
    const body = parse(
      z.object({
        order: z.array(z.number().int()).optional(),
        randomize: z.boolean().optional(),
        lastSeason: z.enum(['loserFirst', 'winnerFirst']).optional(),
      }),
      req.body,
    );
    if (!body.randomize && !body.order && !body.lastSeason) throw badRequest('Send an order, randomize: true, or lastSeason.');
    await service.setDraftOrder(
      req.params.id,
      await requireMember(req, req.params.id),
      body.lastSeason ?? (body.randomize ? 'random' : body.order!),
    );
    res.json({ ok: true });
  });

  api.post('/leagues/:id/draft/start', async (req, res) => {
    await service.startDraft(req.params.id, await requireMember(req, req.params.id));
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/pick', async (req, res) => {
    const body = parse(z.object({ playerId: z.string().min(1), pickNo: z.number().int().positive().optional() }), req.body);
    await service.makePick(req.params.id, await requireMember(req, req.params.id), body.playerId, body.pickNo);
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/undo', async (req, res) => {
    await service.undoPick(req.params.id, await requireMember(req, req.params.id));
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/clock', async (req, res) => {
    const body = parse(z.object({ pickSeconds: z.number().int().nullable() }), req.body);
    await service.setPickClock(req.params.id, await requireMember(req, req.params.id), body.pickSeconds);
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/schedule', async (req, res) => {
    const body = parse(z.object({ at: z.string().max(64).nullable() }), req.body);
    await service.scheduleDraft(req.params.id, await requireMember(req, req.params.id), body.at);
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/window', async (req, res) => {
    const window = z.object({ dayStartHour: z.number().int().min(0).max(24), dayEndHour: z.number().int().min(0).max(24), timeZone: z.string().max(64) });
    const body = parse(z.object({ window: window.nullable() }), req.body);
    await service.setDraftWindow(req.params.id, await requireMember(req, req.params.id), body.window);
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/pause', async (req, res) => {
    const body = parse(z.object({ paused: z.boolean() }), req.body);
    await service.pauseDraft(req.params.id, await requireMember(req, req.params.id), body.paused);
    res.json(await draftOut(req.params.id));
  });

  api.post('/leagues/:id/draft/reset', async (req, res) => {
    await service.resetDraft(req.params.id, await requireMember(req, req.params.id));
    res.json(await draftOut(req.params.id));
  });

  // --------------------------------------------------- players & moves

  api.get('/leagues/:id/players', async (req, res) => {
    const position = typeof req.query.pos === 'string' && req.query.pos ? req.query.pos : undefined;
    const players = await service.searchPlayers(req.params.id, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      position,
      available: req.query.available === '1' || req.query.available === 'true',
      limit: req.query.limit ? intParam(String(req.query.limit), 'limit') : undefined,
      sort: (['proj', 'total', 'seed', 'games'] as const).find((x) => x === req.query.sort) ?? 'rank',
      asc: req.query.dir === 'asc',
      playoffs: req.query.playoffs === '1' || req.query.playoffs === 'true',
      nfl: typeof req.query.nfl === 'string' && /^[A-Za-z]{2,3}$/.test(req.query.nfl) ? req.query.nfl : undefined,
      status: (['playoffs', 'clinched', 'in', 'hunt', 'out'] as const).find((x) => x === req.query.status),
      healthy: req.query.healthy === '1',
      ids: typeof req.query.ids === 'string' ? req.query.ids.split(',').filter(Boolean).slice(0, 200) : undefined,
    });
    res.json({ players });
  });

  api.get('/leagues/:id/players/:playerId', async (req, res) => {
    res.json(await service.playerDetail(req.params.id, req.params.playerId));
  });

  api.get('/leagues/:id/players/:playerId/news', async (req, res) => {
    res.json(await service.playerNews(req.params.id, req.params.playerId));
  });

  api.post('/leagues/:id/transactions', async (req, res) => {
    const body = parse(
      z.object({
        teamId: z.number().int(),
        addPlayerId: z.string().min(1).nullable().optional(),
        dropPlayerId: z.string().min(1).nullable().optional(),
      }),
      req.body,
    );
    await service.transact(
      req.params.id,
      await requireMember(req, req.params.id),
      body.teamId,
      body.addPlayerId ?? null,
      body.dropPlayerId ?? null,
    );
    // A waiver claim ends the turn: tell the next team right away.
    const league = await service.league(req.params.id);
    alerts.waivers(req.params.id, await service.waiverSummary(league));
    res.json({ ok: true });
  });

  api.get('/leagues/:id/trending', async (req, res) => {
    await service.league(req.params.id);
    res.json(await service.trending(req.params.id));
  });

  // ------------------------------------------------------------- NFL playoffs

  api.get('/leagues/:id/nfl', async (req, res) => {
    const actor = await actorFor(req, req.params.id);
    res.json(await service.nflStandings(req.params.id, actor.teamId));
  });

  api.get('/leagues/:id/nfl/teams/:team', async (req, res) => {
    res.json(await service.nflTeam(req.params.id, req.params.team.toUpperCase()));
  });

  api.get('/leagues/:id/nfl/teams/:team/news', async (req, res) => {
    res.json(await service.nflTeamNews(req.params.id, req.params.team.toUpperCase()));
  });

  // ------------------------------------------------------------------ waivers

  api.get('/leagues/:id/waivers', async (req, res) => {
    res.json(await waiversOut(req.params.id));
  });

  api.post('/leagues/:id/waivers/pass', async (req, res) => {
    await service.waiverPass(req.params.id, await requireMember(req, req.params.id));
    res.json(await waiversOut(req.params.id));
  });

  api.get('/leagues/:id/waivers/claims', async (req, res) => {
    res.json(await service.waiverClaims(req.params.id, await requireMember(req, req.params.id)));
  });

  api.put('/leagues/:id/waivers/claims', async (req, res) => {
    const body = parse(
      z.object({
        claims: z.array(z.object({ addPlayerId: z.string().min(1).max(20), dropPlayerId: z.string().min(1).max(20).nullable() })).max(MAX_WAIVER_CLAIMS),
      }),
      req.body,
    );
    const claims = await service.setWaiverClaims(req.params.id, await requireMember(req, req.params.id), body.claims);
    void (async () => alerts.waivers(req.params.id, await service.waiverSummary(await service.league(req.params.id))))().catch(() => {});
    res.json(claims);
  });

  api.post('/leagues/:id/waivers/open', async (req, res) => {
    await service.openWaivers(req.params.id, await requireMember(req, req.params.id));
    res.json(await waiversOut(req.params.id));
  });

  api.post('/leagues/:id/waivers/close', async (req, res) => {
    await service.closeWaivers(req.params.id, await requireMember(req, req.params.id));
    res.json(await waiversOut(req.params.id));
  });

  api.get('/leagues/:id/transactions', async (req, res) => {
    res.json(await service.transactions(req.params.id, req.query.all === '1'));
  });

  // ------------------------------------------------------------------ chat

  api.get('/leagues/:id/chat', async (req, res) => {
    await requireMember(req, req.params.id);
    const limit = req.query.limit ? intParam(String(req.query.limit), 'limit') : undefined;
    // A week whose games are all final gets its awards posted (once) before the chat loads.
    await service.postDraftRecap(req.params.id).catch(() => false);
    await service.postWaiverTurn(req.params.id).catch(() => {});
    const week = await service.postWeeklyAwards(req.params.id).catch(() => null);
    if (week != null) alerts.results(req.params.id, week);
    res.json(await service.chat(req.params.id, limit, gifs != null));
  });

  const gifBody = z.object({
    id: z.string().max(128),
    url: z.string().max(600),
    width: z.number().int().min(1).max(2000),
    height: z.number().int().min(1).max(2000),
    title: z.string().max(300).default(''),
    kind: z.enum(['gif', 'meme', 'clip', 'sticker']).default('gif'),
    previewUrl: z.string().max(600).nullable().optional(),
    /** What was searched, for KLIPY's share count. */
    query: z.string().max(60).optional(),
  });
  /** KLIPY's anonymous id for whoever is asking. */
  const customerFor = async (req: Request) => {
    const account = await sessionAccountId(db, req);
    const leagues = account ? [] : await sessionLeagueIds(db, req);
    return klipyCustomerId(account ? `a:${account}` : `l:${leagues.sort().join(',')}`);
  };
  const chatAlert = async (leagueId: string, actor: { teamId: number | null }, posted: { id: number; mentions: number[] | 'all' }, text: string) => {
    const teams = await service.teams(leagueId);
    const name = (id: number) => teams.find((t) => t.id === id)?.name;
    alerts.chat(leagueId, {
      id: posted.id,
      authorTeamId: actor.teamId!,
      author: name(actor.teamId!) ?? 'Someone',
      text: mentionsAsText(text, name),
      mentions: posted.mentions,
      poll: false,
    });
  };

  api.post('/leagues/:id/chat', async (req, res) => {
    const body = parse(
      z.object({
        body: z.string().max(2000).default(''),
        gif: gifBody.nullable().optional(),
        poll: z.array(z.string().max(200)).max(10).nullable().optional(),
      }),
      req.body,
    );
    const actor = await requireMember(req, req.params.id);
    if (body.gif && !gifs) throw badRequest('GIFs aren’t set up on this server.');
    const gif = body.gif ? { id: body.gif.id, url: body.gif.url, width: body.gif.width, height: body.gif.height, title: body.gif.title, kind: body.gif.kind, previewUrl: body.gif.previewUrl ?? null } : null;
    const posted = await service.postChat(req.params.id, actor, body.body, { gif, poll: body.poll });
    if (body.gif && gifs) {
      const g = body.gif;
      void customerFor(req).then((customerId) => gifs.share(g.kind, g.id, { customerId, query: g.query }));
    }
    const teams = await service.teams(req.params.id);
    const name = (id: number) => teams.find((t) => t.id === id)?.name;
    const text = mentionsAsText(body.body.trim(), name) || (body.gif ? `sent ${body.gif.kind === 'clip' ? 'a clip' : body.gif.kind === 'meme' ? 'a meme' : 'a GIF'}` : '');
    alerts.chat(req.params.id, {
      id: posted.id,
      authorTeamId: actor.teamId!,
      author: name(actor.teamId!) ?? 'Someone',
      text,
      mentions: posted.mentions,
      poll: Boolean(body.poll),
    });
    res.status(201).json(await service.chat(req.params.id, undefined, gifs != null));
  });

  api.post('/leagues/:id/chat/:messageId/vote', async (req, res) => {
    const body = parse(z.object({ choice: z.number().int().min(0).max(20) }), req.body);
    const actor = await requireMember(req, req.params.id);
    await service.votePoll(req.params.id, actor, intParam(req.params.messageId, 'message'), body.choice);
    res.json(await service.chat(req.params.id, undefined, gifs != null));
  });

  // A meme from the meme maker: the picture (a JPEG data URL drawn in the browser) and its message.
  api.post('/leagues/:id/chat/meme', async (req, res) => {
    const body = parse(
      z.object({
        data: z.string().min(20).max(600_000),
        width: z.number().int().min(1).max(2000),
        height: z.number().int().min(1).max(2000),
        title: z.string().max(120).default('Meme'),
        body: z.string().max(2000).default(''),
        /** A photo from the phone rather than a meme from the meme maker. */
        photo: z.boolean().default(false),
      }),
      req.body,
    );
    const actor = await requireMember(req, req.params.id);
    const posted = await service.postMeme(req.params.id, actor, body);
    await chatAlert(req.params.id, actor, posted, body.body.trim() || (body.photo ? 'sent a photo 📷' : 'made a meme'));
    res.status(201).json(await service.chat(req.params.id, undefined, gifs != null));
  });

  // ---------------------------------------------------------- direct messages

  api.get('/leagues/:id/dms', async (req, res) => {
    res.json(await service.dmInbox(req.params.id, await requireMember(req, req.params.id)));
  });

  api.get('/leagues/:id/dms/:teamId', async (req, res) => {
    const teamId = parse(z.coerce.number().int().positive(), req.params.teamId);
    res.json(await service.dmThread(req.params.id, await requireMember(req, req.params.id), teamId));
  });

  api.post('/leagues/:id/dms/:teamId', async (req, res) => {
    const teamId = parse(z.coerce.number().int().positive(), req.params.teamId);
    const body = parse(
      z.object({
        body: z.string().max(2000).default(''),
        photo: z
          .object({ data: z.string().min(20).max(600_000), width: z.number().int().min(1).max(2000), height: z.number().int().min(1).max(2000) })
          .nullish(),
      }),
      req.body,
    );
    const actor = await requireMember(req, req.params.id);
    const sent = await service.sendDm(req.params.id, actor, teamId, body.body, body.photo);
    alerts.dm(req.params.id, actor.teamId!, teamId, sent.body || '📷 Sent you a photo');
    res.status(201).json(await service.dmThread(req.params.id, actor, teamId));
  });

  api.get('/leagues/:id/dm-images/:imageId', async (req, res) => {
    const actor = await requireMember(req, req.params.id);
    const image = await service.dmImage(req.params.id, actor, intParam(req.params.imageId, 'image'));
    res.setHeader('content-type', image.mime);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cache-control', 'private, max-age=31536000, immutable');
    res.end(image.bytes);
  });

  api.get('/leagues/:id/chat-images/:imageId', async (req, res) => {
    await requireMember(req, req.params.id);
    const image = await service.chatImage(req.params.id, intParam(req.params.imageId, 'image'));
    res.setHeader('content-type', image.mime);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cache-control', 'private, max-age=31536000, immutable');
    res.end(image.bytes);
  });

  // KLIPY search: ?kind=gif|meme|clip|sticker&q=…&page=…
  api.get('/media', async (req, res) => {
    if ((await sessionLeagueIds(db, req)).length === 0) throw unauthorized();
    if (!gifs) throw new HttpError(503, 'GIFs aren’t set up on this server.');
    const kind = KLIPY_KINDS.find((k) => k === req.query.kind) ?? 'gif';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = req.query.page ? intParam(String(req.query.page), 'page') : 1;
    res.set('cache-control', 'private, max-age=300');
    res.json(await gifs.search(kind, q, { page, customerId: await customerFor(req) }));
  });

  api.post('/leagues/:id/chat/:messageId/reactions', async (req, res) => {
    const body = parse(z.object({ emoji: z.string() }), req.body);
    const actor = await requireMember(req, req.params.id);
    await service.reactToChat(req.params.id, actor, intParam(req.params.messageId, 'message'), body.emoji);
    res.json(await service.chat(req.params.id, undefined, gifs != null));
  });

  api.delete('/leagues/:id/chat/:messageId', async (req, res) => {
    await service.deleteChat(req.params.id, await requireMember(req, req.params.id), intParam(req.params.messageId, 'message'));
    res.json(await service.chat(req.params.id, undefined, gifs != null));
  });

  // ---------------------------------------------------------------- scores

  api.get('/leagues/:id/scores', async (req, res) => {
    res.json(await service.scores(req.params.id));
  });

  api.get('/leagues/:id/wrapped/:teamId', async (req, res) => {
    res.json(await service.wrapped(req.params.id, intParam(req.params.teamId, 'team')));
  });

  api.get('/leagues/:id/paths', async (req, res) => {
    res.json(await service.paths(req.params.id));
  });

  api.get('/leagues/:id/live', async (req, res) => {
    const week = typeof req.query.week === 'string' && req.query.week ? intParam(req.query.week, 'week') : undefined;
    res.json(await service.live(req.params.id, week));
  });

  api.get('/leagues/:id/recap', async (req, res) => {
    const week = typeof req.query.week === 'string' && req.query.week ? intParam(req.query.week, 'week') : undefined;
    res.json(await service.recap(req.params.id, week));
  });

  // ------------------------------------------------------------ phone alerts

  const endpoint = z.string().min(10).max(1000);

  api.get('/push', async (req, res) => {
    const accountId = (await requireAccount(req)).id;
    const ep = typeof req.query.endpoint === 'string' && req.query.endpoint ? req.query.endpoint : null;
    res.json(await alerts.status(accountId, ep));
  });

  api.post('/push/subscribe', async (req, res) => {
    const accountId = (await requireAccount(req)).id;
    const body = parse(
      z.object({ endpoint, keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }) }),
      req.body,
    );
    await alerts.subscribe(accountId, { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth });
    res.json(await alerts.status(accountId, body.endpoint));
  });

  api.post('/push/unsubscribe', async (req, res) => {
    const body = parse(z.object({ endpoint }), req.body);
    const accountId = await sessionAccountId(db, req);
    await alerts.unsubscribe(accountId, body.endpoint);
    res.json({ ok: true });
  });

  api.patch('/push/prefs', async (req, res) => {
    const accountId = (await requireAccount(req)).id;
    const shape = Object.fromEntries(ALERT_KINDS.map((k) => [k.id, z.boolean().optional()]));
    const prefs = await alerts.setPrefs(accountId, parse(z.object(shape), req.body));
    res.json({ prefs });
  });

  api.post('/push/test', async (req, res) => {
    const accountId = (await requireAccount(req)).id;
    res.json({ sent: await alerts.test(accountId) });
  });

  /**
   * The daily alerts run (vercel cron). With CRON_SECRET set it needs that secret; without it,
   * anyone may call it but it runs at most once an hour (every alert is sent once anyway).
   */
  api.get('/cron/daily', async (req, res) => {
    if (cronSecret) {
      if (req.get('authorization') !== `Bearer ${cronSecret}`) throw unauthorized('Not allowed.');
    } else {
      const hour = now().toISOString().slice(0, 13);
      const claimed = await db.query(
        `INSERT INTO app_settings (key, value) VALUES ('cron:last', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE app_settings.value <> EXCLUDED.value RETURNING key`,
        [hour],
      );
      if (claimed.length === 0) {
        res.json({ skipped: 'Already ran this hour.' });
        return;
      }
    }
    res.json(await alerts.daily());
  });

  /** Every 15 minutes (a Vercel schedule): waiver turns that started while nobody had the app open. */
  api.get('/cron/waivers', async (req, res) => {
    if (cronSecret) {
      if (req.get('authorization') !== `Bearer ${cronSecret}`) throw unauthorized('Not allowed.');
    } else {
      // No secret: at most once every 5 minutes, whoever calls.
      const slot = String(Math.floor(now().getTime() / 300_000));
      const claimed = await db.query(
        `INSERT INTO app_settings (key, value) VALUES ('cron:waivers', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE app_settings.value <> EXCLUDED.value RETURNING key`,
        [slot],
      );
      if (claimed.length === 0) {
        res.json({ skipped: 'Ran in the last few minutes.' });
        return;
      }
    }
    res.json(await alerts.waiverTick());
  });

  api.use((_req, _res, next) => next(notFound('Unknown API route.')));

  app.use('/api', api);
  app.locals.alerts = alerts;

  // --------------------------------------------------------- web client
  const clientDir = opts.clientDir;
  if (clientDir && fs.existsSync(clientDir)) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    // A missing app file (from an older version) is a 404, never the page.
    app.use('/assets', (_req, res) => {
      res.status(404).end();
    });
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError || err instanceof SleeperError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  return app;
}
