/**
 * Mona Lisa accounts: a username and a numeric PIN that sign in to every team the account owns,
 * on any device. A phone number is optional and is used only for PIN resets by text.
 *
 * Teams join an account when it creates or joins a league, or when its owner signs in to an older
 * team with that team's PIN once. A team that belongs to an account loses its team PIN: from then
 * on only the account opens it (the commissioner can still unlink it).
 */
import { hashPin, randomId, verifyPin } from './auth.js';
import { isUniqueViolation, nowIso, one, type DB, type Queryable } from './db.js';
import { HttpError, badRequest, conflict, notFound, unauthorized } from './errors.js';
import type { LeagueService, TeamRow } from './service.js';
import { formatPhone, usernameKey } from '../shared/account.js';
import type { AccountView, LeagueTeam } from '../shared/types.js';

export interface AccountRow {
  id: string;
  username: string;
  username_key: string;
  pin_hash: string;
  phone: string | null;
  phone_verified_at: string | null;
  created_at: string;
}

type TeamWithLeague = TeamRow & { league_name: string; league_season: number; league_start_week: number };

const TEAM_WITH_LEAGUE = `SELECT t.*, l.name AS league_name, l.season AS league_season, l.start_week AS league_start_week
  FROM teams t JOIN leagues l ON l.id = t.league_id`;

export class AccountService {
  constructor(
    private readonly db: DB,
    private readonly leagues: LeagueService,
  ) {}

  byId(id: string): Promise<AccountRow | undefined> {
    return one<AccountRow>(this.db, 'SELECT * FROM accounts WHERE id = $1', [id]);
  }

  byUsername(username: string): Promise<AccountRow | undefined> {
    return one<AccountRow>(this.db, 'SELECT * FROM accounts WHERE username_key = $1', [usernameKey(username)]);
  }

  async require(id: string | null): Promise<AccountRow> {
    const account = id ? await this.byId(id) : undefined;
    if (!account) throw unauthorized('Sign in to your account first.');
    return account;
  }

  async create(input: { username: string; pin: string; phone: string | null }): Promise<AccountRow> {
    const row: AccountRow = {
      id: randomId(),
      username: input.username.trim(),
      username_key: usernameKey(input.username),
      pin_hash: hashPin(input.pin),
      phone: input.phone,
      phone_verified_at: null,
      created_at: nowIso(),
    };
    try {
      await this.db.query(
        `INSERT INTO accounts (id, username, username_key, pin_hash, phone, phone_verified_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [row.id, row.username, row.username_key, row.pin_hash, row.phone, row.phone_verified_at, row.created_at],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('That username is taken. Try another.');
      throw err;
    }
    return row;
  }

  /** The account if the PIN is right; undefined if there's no such account or the PIN is wrong. */
  async login(username: string, pin: string): Promise<AccountRow | undefined> {
    const account = await this.byUsername(username);
    if (!account) {
      // Spend about as long as a real check, so timing doesn't say which usernames exist.
      verifyPin(pin, hashPin('0000'));
      return undefined;
    }
    return verifyPin(pin, account.pin_hash) ? account : undefined;
  }

  pinMatches(account: AccountRow, pin: string): boolean {
    return verifyPin(pin, account.pin_hash);
  }

  async update(
    account: AccountRow,
    patch: { username?: string; pin?: string; phone?: string | null },
  ): Promise<void> {
    const username = patch.username?.trim() || account.username;
    const phoneChanged = patch.phone !== undefined && patch.phone !== account.phone;
    try {
      await this.db.query(
        `UPDATE accounts SET username = $1, username_key = $2, pin_hash = $3, phone = $4, phone_verified_at = $5 WHERE id = $6`,
        [
          username,
          usernameKey(username),
          patch.pin ? hashPin(patch.pin) : account.pin_hash,
          phoneChanged ? patch.phone : account.phone,
          phoneChanged ? null : account.phone_verified_at,
          account.id,
        ],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('That username is taken. Try another.');
      throw err;
    }
  }

  /** A new PIN after a texted code proved the phone (which also counts as verifying it). */
  async resetPin(account: AccountRow, pin: string): Promise<void> {
    await this.db.query('UPDATE accounts SET pin_hash = $1, phone_verified_at = $2 WHERE id = $3', [
      hashPin(pin),
      account.phone_verified_at ?? nowIso(),
      account.id,
    ]);
  }

  async markPhoneVerified(account: AccountRow): Promise<void> {
    await this.db.query('UPDATE accounts SET phone_verified_at = $1 WHERE id = $2', [nowIso(), account.id]);
  }

  /**
   * Move a team into the account: the account takes it over and its team PIN is dropped. Only for
   * a team no account owns yet, in a league where the account has no team.
   */
  async linkTeam(accountId: string, teamId: number, q: Queryable = this.db): Promise<void> {
    const team = await one<TeamRow>(q, 'SELECT * FROM teams WHERE id = $1', [teamId]);
    if (!team) throw notFound('Team not found.');
    if (team.account_id === accountId) return;
    if (team.account_id) throw conflict('That team already belongs to another account.');
    const mine = await one<{ name: string }>(q, 'SELECT name FROM teams WHERE league_id = $1 AND account_id = $2', [
      team.league_id,
      accountId,
    ]);
    if (mine) throw conflict(`Your account already has a team in that league: ${mine.name}.`);
    try {
      const done = await q.query(
        'UPDATE teams SET account_id = $1, pin_hash = NULL WHERE id = $2 AND account_id IS NULL RETURNING id',
        [accountId, teamId],
      );
      if (done.length === 0) throw conflict('That team already belongs to another account.');
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Your account already has a team in that league.');
      throw err;
    }
  }

  /** Link the teams that can be linked; the rest are skipped quietly (the screen lists what joined). */
  async linkTeams(accountId: string, teamIds: number[]): Promise<number[]> {
    const linked: number[] = [];
    for (const id of new Set(teamIds)) {
      try {
        await this.linkTeam(accountId, id);
        linked.push(id);
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
      }
    }
    return linked;
  }

  private leagueTeam(r: TeamWithLeague): LeagueTeam {
    return {
      leagueId: r.league_id,
      leagueName: r.league_name,
      season: r.league_season,
      startWeek: r.league_start_week,
      team: this.leagues.toTeamSummary(r),
    };
  }

  /**
   * What GET /api/account shows: the account (if signed in), its teams, and the teams this browser
   * is signed in to by team PIN that could join it.
   */
  async view(accountId: string | null, pinTeamIds: number[], sms: boolean): Promise<AccountView> {
    const account = accountId ? await this.byId(accountId) : undefined;
    const owned = account
      ? await this.db.query<TeamWithLeague>(`${TEAM_WITH_LEAGUE} WHERE t.account_id = $1 ORDER BY l.created_at DESC, t.id`, [
          account.id,
        ])
      : [];
    const ownedLeagues = new Set(owned.map((t) => t.league_id));
    const device =
      pinTeamIds.length > 0
        ? await this.db.query<TeamWithLeague>(
            `${TEAM_WITH_LEAGUE} WHERE t.id = ANY($1::int[]) AND t.account_id IS NULL ORDER BY l.created_at DESC, t.id`,
            [pinTeamIds],
          )
        : [];
    return {
      account: account
        ? {
            id: account.id,
            username: account.username,
            phone: account.phone ? formatPhone(account.phone) : null,
            phoneVerified: account.phone_verified_at != null,
            createdAt: account.created_at,
          }
        : null,
      teams: owned.map((t) => this.leagueTeam(t)),
      deviceTeams: device.filter((t) => !ownedLeagues.has(t.league_id)).map((t) => this.leagueTeam(t)),
      sms,
    };
  }

  /** Throws unless the account's phone can get a code. */
  requirePhone(account: AccountRow): string {
    if (!account.phone) {
      throw badRequest('That account has no phone number. Ask your commissioner to unlink your team, then claim it again.');
    }
    return account.phone;
  }
}
