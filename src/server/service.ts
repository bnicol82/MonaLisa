/**
 * League logic: creation, teams, weekly lineups and locks, the snake draft,
 * free-agent moves, Sleeper imports and scoring.
 */
import type { DB } from './db';
import { nowIso } from './db';
import { SleeperClient } from './sleeper';
import { hashPin, randomCode, randomId, verifyPin } from './auth';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { POSITIONS, clampTeams, defaultBenchSlots, rosterSize } from '../shared/rules';
import { computePoints, roundPoints, DEFAULT_SCORING_PRESET, SCORING_PRESETS, type ScoringPreset, type ScoringSettings } from '../shared/scoring';
import { defaultLockTime, leagueWeeks, weekLabel, weekShortLabel } from '../shared/weeks';
import { fillLineup, sanitizeLineup, validateLineup, type LineupSlots, type RosterEntry } from '../shared/lineup';
import { shuffle, snakeOrder } from '../shared/draft';
import type {
  DraftState,
  DraftStatus,
  LeagueDetail,
  PlayerInfo,
  RosterPlayer,
  ScoresResponse,
  TeamDetail,
  TeamSummary,
  TeamWeekScore,
  TeamWeekView,
  WeekInfo,
} from '../shared/types';

/** A week's stats are treated as final (stat corrections included) this long after it locks. */
export const WEEK_FINAL_AFTER_MS = 7 * 86_400_000;

export interface LeagueRow {
  id: string;
  name: string;
  season: number;
  start_week: number;
  max_teams: number;
  bench_slots: number;
  bench_auto: number;
  scoring_json: string;
  scoring_source: string;
  sleeper_league_id: string | null;
  invite_code: string;
  allow_free_agency: number;
  draft_status: DraftStatus;
  created_at: string;
}

export interface TeamRow {
  id: number;
  league_id: string;
  name: string;
  manager_name: string;
  sleeper_user_id: string | null;
  avatar: string | null;
  pin_hash: string | null;
  is_commissioner: number;
  draft_slot: number | null;
  created_at: string;
}

export interface Actor {
  teamId: number | null;
  isCommissioner: boolean;
}

export interface CreateLeagueInput {
  name: string;
  season: number;
  startWeek: number;
  maxTeams: number;
  benchSlots?: number | null;
  allowFreeAgency: boolean;
  scoringPreset?: ScoringPreset;
  sleeperLeagueId?: string | null;
  importMembers?: boolean;
  importRosters?: boolean;
  /** Which Sleeper member the creator is, when importing members. */
  mySleeperUserId?: string | null;
  team: { name: string; managerName: string; pin: string };
}

export class LeagueService {
  constructor(
    readonly db: DB,
    readonly sleeper: SleeperClient,
    readonly now: () => Date = () => new Date(),
  ) {}

  // ------------------------------------------------------------------ reads

  league(id: string): LeagueRow {
    const row = this.db.prepare('SELECT * FROM leagues WHERE id = ?').get(id) as LeagueRow | undefined;
    if (!row) throw notFound('League not found.');
    return row;
  }

  leagueByInvite(code: string): LeagueRow {
    const row = this.db.prepare('SELECT * FROM leagues WHERE invite_code = ?').get(code.trim().toUpperCase()) as
      | LeagueRow
      | undefined;
    if (!row) throw notFound('No league uses that invite code.');
    return row;
  }

  teams(leagueId: string): TeamRow[] {
    return this.db
      .prepare('SELECT * FROM teams WHERE league_id = ? ORDER BY COALESCE(draft_slot, 999), id')
      .all(leagueId) as TeamRow[];
  }

  team(leagueId: string, teamId: number): TeamRow {
    const row = this.db.prepare('SELECT * FROM teams WHERE id = ? AND league_id = ?').get(teamId, leagueId) as
      | TeamRow
      | undefined;
    if (!row) throw notFound('Team not found.');
    return row;
  }

  scoring(league: LeagueRow): ScoringSettings {
    return JSON.parse(league.scoring_json) as ScoringSettings;
  }

  actor(leagueId: string, teamId: number | null): Actor {
    if (teamId == null) return { teamId: null, isCommissioner: false };
    const row = this.db.prepare('SELECT is_commissioner FROM teams WHERE id = ? AND league_id = ?').get(teamId, leagueId) as
      | { is_commissioner: number }
      | undefined;
    if (!row) return { teamId: null, isCommissioner: false };
    return { teamId, isCommissioner: row.is_commissioner === 1 };
  }

  weeks(league: LeagueRow): WeekInfo[] {
    const rows = this.db.prepare('SELECT week, lock_at FROM week_locks WHERE league_id = ?').all(league.id) as {
      week: number;
      lock_at: string | null;
    }[];
    const byWeek = new Map(rows.map((r) => [r.week, r.lock_at]));
    const now = this.now().getTime();
    return leagueWeeks(league.start_week).map((week) => {
      const lockAt = byWeek.has(week) ? byWeek.get(week)! : defaultLockTime(league.season, week).toISOString();
      return {
        week,
        label: weekLabel(week),
        short: weekShortLabel(week),
        lockAt,
        locked: lockAt != null && Date.parse(lockAt) <= now,
      };
    });
  }

  private weekInfo(league: LeagueRow, week: number): WeekInfo {
    const info = this.weeks(league).find((w) => w.week === week);
    if (!info) throw badRequest(`${weekLabel(week)} is not part of this league.`);
    return info;
  }

  toTeamSummary(t: TeamRow): TeamSummary {
    return {
      id: t.id,
      name: t.name,
      managerName: t.manager_name,
      avatar: t.avatar,
      isCommissioner: t.is_commissioner === 1,
      claimed: t.pin_hash != null,
      draftSlot: t.draft_slot,
      sleeperUserId: t.sleeper_user_id,
    };
  }

  leagueDetail(id: string, myTeamId: number | null): LeagueDetail {
    const league = this.league(id);
    const actor = this.actor(id, myTeamId);
    const weeks = this.weeks(league);
    return {
      id: league.id,
      name: league.name,
      season: league.season,
      startWeek: league.start_week,
      maxTeams: league.max_teams,
      benchSlots: league.bench_slots,
      benchAuto: league.bench_auto === 1,
      rosterSize: rosterSize(league.bench_slots),
      scoring: this.scoring(league),
      scoringSource: league.scoring_source,
      sleeperLeagueId: league.sleeper_league_id,
      inviteCode: actor.teamId != null ? league.invite_code : null,
      allowFreeAgency: league.allow_free_agency === 1,
      draftStatus: league.draft_status,
      teams: this.teams(id).map((t) => this.toTeamSummary(t)),
      weeks,
      currentWeek: weeks.find((w) => !w.locked)?.week ?? null,
      myTeamId: actor.teamId,
      isCommissioner: actor.isCommissioner,
    };
  }

  // ------------------------------------------------------------ league setup

  async createLeague(input: CreateLeagueInput): Promise<{ leagueId: string; teamId: number }> {
    const preset = input.scoringPreset ?? DEFAULT_SCORING_PRESET;
    let scoring: ScoringSettings = SCORING_PRESETS[preset].settings;
    let scoringSource = `preset:${preset}`;
    let members: Awaited<ReturnType<SleeperClient['getLeaguePreview']>>['members'] = [];

    if (input.sleeperLeagueId) {
      const preview = await this.sleeper.getLeaguePreview(input.sleeperLeagueId);
      scoring = preview.scoring;
      scoringSource = `sleeper:${preview.leagueId}`;
      members = preview.members;
    }

    const maxTeams = clampTeams(input.maxTeams);
    const benchAuto = input.benchSlots == null;
    const benchSlots = benchAuto ? defaultBenchSlots(maxTeams) : input.benchSlots!;
    const id = randomId();
    const createdAt = nowIso();

    const importMembers = Boolean(input.sleeperLeagueId && input.importMembers && members.length > 0);
    let me = importMembers ? members.find((m) => m.userId === input.mySleeperUserId) : undefined;
    if (importMembers && !me) throw badRequest('Pick which Sleeper manager you are.');
    // Keep the creator plus as many other members as fit in the league.
    const others = importMembers ? members.filter((m) => m !== me).slice(0, maxTeams - 1) : [];

    let myTeamId = 0;
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO leagues (id, name, season, start_week, max_teams, bench_slots, bench_auto, scoring_json,
             scoring_source, sleeper_league_id, invite_code, allow_free_agency, draft_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pre', ?)`,
        )
        .run(
          id,
          input.name.trim(),
          input.season,
          input.startWeek,
          maxTeams,
          benchSlots,
          benchAuto ? 1 : 0,
          JSON.stringify(scoring),
          scoringSource,
          input.sleeperLeagueId ?? null,
          this.uniqueInviteCode(),
          input.allowFreeAgency ? 1 : 0,
          createdAt,
        );
      this.seedWeekLocks(id, input.season, input.startWeek);

      const insertTeam = this.db.prepare(
        `INSERT INTO teams (league_id, name, manager_name, sleeper_user_id, avatar, pin_hash, is_commissioner, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      myTeamId = Number(
        insertTeam.run(
          id,
          input.team.name.trim(),
          input.team.managerName.trim(),
          me?.userId ?? null,
          me?.avatar ?? null,
          hashPin(input.team.pin),
          1,
          createdAt,
        ).lastInsertRowid,
      );
      for (const m of others) {
        insertTeam.run(id, m.teamName ?? `Team ${m.displayName}`, m.displayName, m.userId, m.avatar, null, 0, createdAt);
      }
    });
    tx();

    if (importMembers && input.importRosters) {
      await this.importSleeperRosters(id);
    }
    return { leagueId: id, teamId: myTeamId };
  }

  private uniqueInviteCode(): string {
    for (;;) {
      const code = randomCode(6);
      if (!this.db.prepare('SELECT 1 FROM leagues WHERE invite_code = ?').get(code)) return code;
    }
  }

  private seedWeekLocks(leagueId: string, season: number, startWeek: number): void {
    const insert = this.db.prepare('INSERT OR IGNORE INTO week_locks (league_id, week, lock_at) VALUES (?, ?, ?)');
    for (const week of leagueWeeks(startWeek)) insert.run(leagueId, week, defaultLockTime(season, week).toISOString());
  }

  updateSettings(
    leagueId: string,
    actor: Actor,
    patch: { name?: string; startWeek?: number; maxTeams?: number; benchSlots?: number | null; allowFreeAgency?: boolean },
  ): void {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    const preDraft = league.draft_status === 'pre' && this.rosterCount(leagueId) === 0;
    const teamCount = this.teams(leagueId).length;

    const next = { ...league };
    if (patch.name !== undefined) next.name = patch.name.trim();
    if (patch.allowFreeAgency !== undefined) next.allow_free_agency = patch.allowFreeAgency ? 1 : 0;
    if (patch.startWeek !== undefined && patch.startWeek !== league.start_week) {
      const firstLocked = this.weeks(league).find((w) => w.locked);
      if (firstLocked) throw conflict('The start week can’t change once a week has locked.');
      next.start_week = patch.startWeek;
    }
    if (patch.maxTeams !== undefined && patch.maxTeams !== league.max_teams) {
      if (!preDraft) throw conflict('League size can’t change after the draft starts.');
      const size = clampTeams(patch.maxTeams);
      if (size < teamCount) throw conflict(`There are already ${teamCount} teams.`);
      next.max_teams = size;
    }
    if (patch.benchSlots !== undefined) {
      const auto = patch.benchSlots == null;
      const slots = auto ? defaultBenchSlots(next.max_teams) : patch.benchSlots!;
      if (slots !== league.bench_slots && !preDraft) throw conflict('Bench size can’t change after the draft starts.');
      next.bench_slots = slots;
      next.bench_auto = auto ? 1 : 0;
    } else if (next.bench_auto === 1) {
      next.bench_slots = defaultBenchSlots(next.max_teams);
    }

    this.db
      .prepare(
        `UPDATE leagues SET name = ?, start_week = ?, max_teams = ?, bench_slots = ?, bench_auto = ?, allow_free_agency = ?
         WHERE id = ?`,
      )
      .run(next.name, next.start_week, next.max_teams, next.bench_slots, next.bench_auto, next.allow_free_agency, leagueId);
    if (next.start_week !== league.start_week) this.seedWeekLocks(leagueId, league.season, next.start_week);
  }

  async setLockTimes(leagueId: string, actor: Actor, locks: { week: number; lockAt: string | null }[]): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    const valid = new Set(leagueWeeks(league.start_week));
    const players = await this.playersOrEmpty();
    // Snapshot lineups for weeks that are locked now, before any lock moves.
    this.snapshotLockedWeeks(league, players);
    const upsert = this.db.prepare(
      'INSERT INTO week_locks (league_id, week, lock_at) VALUES (?, ?, ?) ON CONFLICT(league_id, week) DO UPDATE SET lock_at = excluded.lock_at',
    );
    this.db.transaction(() => {
      for (const { week, lockAt } of locks) {
        if (!valid.has(week)) throw badRequest(`${weekLabel(week)} is not part of this league.`);
        if (lockAt != null && Number.isNaN(Date.parse(lockAt))) throw badRequest(`Invalid lock time for ${weekLabel(week)}.`);
        upsert.run(leagueId, week, lockAt == null ? null : new Date(lockAt).toISOString());
      }
    })();
    this.snapshotLockedWeeks(this.league(leagueId), players);
  }

  async syncScoringFromSleeper(leagueId: string, actor: Actor, sleeperLeagueId?: string): Promise<void> {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    const sid = sleeperLeagueId ?? league.sleeper_league_id;
    if (!sid) throw badRequest('This league isn’t linked to a Sleeper league.');
    const preview = await this.sleeper.getLeaguePreview(sid);
    this.db
      .prepare('UPDATE leagues SET scoring_json = ?, scoring_source = ?, sleeper_league_id = ? WHERE id = ?')
      .run(JSON.stringify(preview.scoring), `sleeper:${preview.leagueId}`, preview.leagueId, leagueId);
  }

  setScoringPreset(leagueId: string, actor: Actor, preset: ScoringPreset): void {
    if (!actor.isCommissioner) throw forbidden();
    this.league(leagueId);
    this.db
      .prepare('UPDATE leagues SET scoring_json = ?, scoring_source = ? WHERE id = ?')
      .run(JSON.stringify(SCORING_PRESETS[preset].settings), `preset:${preset}`, leagueId);
  }

  // ------------------------------------------------------------------ teams

  joinInfo(code: string) {
    const league = this.leagueByInvite(code);
    const teams = this.teams(league.id);
    return {
      league: {
        id: league.id,
        name: league.name,
        season: league.season,
        startWeek: league.start_week,
        maxTeams: league.max_teams,
        draftStatus: league.draft_status,
      },
      teams: teams.map((t) => this.toTeamSummary(t)),
      openSpots: league.draft_status === 'pre' ? Math.max(0, league.max_teams - teams.length) : 0,
    };
  }

  join(code: string, input: { claimTeamId?: number | null; teamName?: string; managerName?: string; pin: string }): {
    leagueId: string;
    teamId: number;
  } {
    const league = this.leagueByInvite(code);
    if (input.claimTeamId != null) {
      const team = this.team(league.id, input.claimTeamId);
      if (team.pin_hash) throw conflict('That team has already been claimed. Sign in with its PIN instead.');
      this.db
        .prepare('UPDATE teams SET pin_hash = ?, name = ?, manager_name = ? WHERE id = ?')
        .run(
          hashPin(input.pin),
          input.teamName?.trim() || team.name,
          input.managerName?.trim() || team.manager_name,
          team.id,
        );
      return { leagueId: league.id, teamId: team.id };
    }
    if (!input.teamName?.trim() || !input.managerName?.trim()) throw badRequest('Team name and your name are required.');
    if (league.draft_status !== 'pre') throw conflict('The draft has started; ask the commissioner to add you.');
    const count = this.teams(league.id).length;
    if (count >= league.max_teams) throw conflict(`This league is full (${league.max_teams} teams).`);
    const result = this.db
      .prepare(
        `INSERT INTO teams (league_id, name, manager_name, pin_hash, is_commissioner, created_at) VALUES (?, ?, ?, ?, 0, ?)`,
      )
      .run(league.id, input.teamName.trim(), input.managerName.trim(), hashPin(input.pin), nowIso());
    return { leagueId: league.id, teamId: Number(result.lastInsertRowid) };
  }

  checkPin(leagueId: string, teamId: number, pin: string): boolean {
    const team = this.team(leagueId, teamId);
    if (!team.pin_hash) throw conflict('That team hasn’t been claimed yet. Use the league invite link to claim it.');
    return verifyPin(pin, team.pin_hash);
  }

  updateTeam(leagueId: string, actor: Actor, teamId: number, patch: { name?: string; managerName?: string; pin?: string }): void {
    this.requireOwnerOrCommish(actor, teamId);
    const team = this.team(leagueId, teamId);
    this.db
      .prepare('UPDATE teams SET name = ?, manager_name = ?, pin_hash = ? WHERE id = ?')
      .run(
        patch.name?.trim() || team.name,
        patch.managerName?.trim() || team.manager_name,
        patch.pin ? hashPin(patch.pin) : team.pin_hash,
        teamId,
      );
  }

  /** Commissioner: release a team so its manager can claim it again with a new PIN. */
  releaseTeam(leagueId: string, actor: Actor, teamId: number): void {
    if (!actor.isCommissioner) throw forbidden();
    const team = this.team(leagueId, teamId);
    if (team.is_commissioner) throw conflict('The commissioner’s team can’t be released.');
    this.db.prepare('UPDATE teams SET pin_hash = NULL WHERE id = ?').run(teamId);
    this.db.prepare('DELETE FROM session_teams WHERE team_id = ?').run(teamId);
  }

  removeTeam(leagueId: string, actor: Actor, teamId: number): void {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    const team = this.team(leagueId, teamId);
    if (team.is_commissioner) throw conflict('The commissioner’s team can’t be removed.');
    if (league.draft_status !== 'pre') throw conflict('Teams can’t be removed after the draft starts.');
    this.db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
  }

  private requireOwnerOrCommish(actor: Actor, teamId: number): void {
    if (actor.teamId == null) throw forbidden('Sign in to your team first.');
    if (actor.teamId !== teamId && !actor.isCommissioner) throw forbidden('That’s not your team.');
  }

  // ---------------------------------------------------------------- rosters

  private rosterCount(leagueId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM roster_players WHERE league_id = ?').get(leagueId) as { n: number }).n;
  }

  rosterIds(teamId: number): { player_id: string; acquired_via: string }[] {
    return this.db
      .prepare('SELECT player_id, acquired_via FROM roster_players WHERE team_id = ? ORDER BY acquired_at, rowid')
      .all(teamId) as { player_id: string; acquired_via: string }[];
  }

  private rosterEntries(teamId: number, players: Map<string, PlayerInfo>): RosterEntry[] {
    return this.rosterIds(teamId).map(({ player_id }) => {
      const p = players.get(player_id);
      // If player data is unavailable, don't knock saved starters out of their slots.
      return { playerId: player_id, positions: p?.positions ?? POSITIONS, rank: p?.rank ?? null };
    });
  }

  /** Commissioner: copy each linked team's players from the Sleeper league. */
  async importSleeperRosters(leagueId: string): Promise<{ imported: number; skipped: string[] }> {
    const league = this.league(leagueId);
    if (!league.sleeper_league_id) throw badRequest('This league isn’t linked to a Sleeper league.');
    if (league.draft_status === 'drafting') throw conflict('A draft is in progress.');
    const [preview, players] = await Promise.all([this.sleeper.getLeaguePreview(league.sleeper_league_id), this.sleeper.getPlayers()]);
    const max = rosterSize(league.bench_slots);
    const skipped: string[] = [];
    let imported = 0;
    const teams = this.teams(leagueId);
    this.snapshotLockedWeeks(league, players);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM roster_players WHERE league_id = ?').run(leagueId);
      const insert = this.db.prepare(
        `INSERT OR IGNORE INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at) VALUES (?, ?, ?, 'sleeper', ?)`,
      );
      for (const team of teams) {
        const member = preview.members.find((m) => m.userId === team.sleeper_user_id);
        if (!member) continue;
        const eligible = member.rosterPlayerIds
          .map((id) => players.get(id))
          .filter((p): p is PlayerInfo => p != null)
          .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
        eligible.forEach((p, i) => {
          if (i >= max) {
            skipped.push(`${p.name} (${team.name}: roster full)`);
            return;
          }
          insert.run(leagueId, team.id, p.id, nowIso());
          imported++;
        });
      }
      this.db.prepare(`UPDATE leagues SET draft_status = 'complete' WHERE id = ?`).run(leagueId);
    })();
    return { imported, skipped };
  }

  // ---------------------------------------------------------------- lineups

  private explicitLineups(teamId: number): Map<number, LineupSlots> {
    const rows = this.db.prepare('SELECT week, slots_json FROM lineups WHERE team_id = ?').all(teamId) as {
      week: number;
      slots_json: string;
    }[];
    return new Map(rows.map((r) => [r.week, JSON.parse(r.slots_json) as LineupSlots]));
  }

  /**
   * The lineup that counts for each league week: a saved lineup for that week,
   * else the latest earlier saved lineup (minus players no longer on the roster),
   * else an automatic lineup from the roster. Locked weeks use the saved copy as-is.
   */
  private effectiveLineups(
    league: LeagueRow,
    teamId: number,
    players: Map<string, PlayerInfo>,
  ): Map<number, { slots: LineupSlots; explicit: boolean }> {
    const roster = this.rosterEntries(teamId, players);
    const saved = this.explicitLineups(teamId);
    const out = new Map<number, { slots: LineupSlots; explicit: boolean }>();
    for (const w of this.weeks(league)) {
      const own = saved.get(w.week);
      if (own) {
        out.set(w.week, { slots: w.locked ? own : sanitizeLineup(own, roster), explicit: true });
        continue;
      }
      const earlier = [...saved.keys()].filter((k) => k < w.week).sort((a, b) => b - a)[0];
      const slots = earlier != null ? sanitizeLineup(saved.get(earlier), roster) : fillLineup([], roster);
      out.set(w.week, { slots, explicit: false });
    }
    return out;
  }

  /** Freeze lineups for locked weeks so later roster moves don't rewrite history. */
  snapshotLockedWeeks(league: LeagueRow, players: Map<string, PlayerInfo>): void {
    const locked = this.weeks(league).filter((w) => w.locked);
    // Without player data an automatic lineup would be arbitrary, so wait.
    if (locked.length === 0 || players.size === 0) return;
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO lineups (team_id, week, slots_json, updated_at) VALUES (?, ?, ?, ?)',
    );
    for (const team of this.teams(league.id)) {
      const saved = this.explicitLineups(team.id);
      if (locked.every((w) => saved.has(w.week))) continue;
      const effective = this.effectiveLineups(league, team.id, players);
      for (const w of locked) {
        if (saved.has(w.week)) continue;
        insert.run(team.id, w.week, JSON.stringify(effective.get(w.week)!.slots), nowIso());
      }
    }
  }

  players(): Promise<Map<string, PlayerInfo>> {
    return this.sleeper.getPlayers();
  }

  private playersOrEmpty(): Promise<Map<string, PlayerInfo>> {
    return this.players().catch(() => new Map<string, PlayerInfo>());
  }

  async setLineup(leagueId: string, actor: Actor, teamId: number, week: number, slots: LineupSlots): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    const league = this.league(leagueId);
    this.team(leagueId, teamId);
    const info = this.weekInfo(league, week);
    if (info.locked) throw conflict(`${info.label} lineups are locked.`);
    const players = await this.players();
    const roster = this.rosterEntries(teamId, players);
    const errors = validateLineup(slots, roster);
    if (errors.length) throw badRequest(errors.join(' '));
    this.snapshotLockedWeeks(league, players);
    this.db
      .prepare(
        `INSERT INTO lineups (team_id, week, slots_json, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(team_id, week) DO UPDATE SET slots_json = excluded.slots_json, updated_at = excluded.updated_at`,
      )
      .run(teamId, week, JSON.stringify(slots), nowIso());
  }

  // ------------------------------------------------------------------ draft

  private draftOrder(leagueId: string): number[] {
    return this.teams(leagueId).map((t) => t.id);
  }

  async draftState(leagueId: string): Promise<DraftState> {
    const league = this.league(leagueId);
    const rounds = rosterSize(league.bench_slots);
    const order = this.draftOrder(leagueId);
    const picks = this.db
      .prepare('SELECT pick_no, team_id, player_id, made_at FROM draft_picks WHERE league_id = ? ORDER BY pick_no')
      .all(leagueId) as { pick_no: number; team_id: number; player_id: string; made_at: string }[];
    const slots = snakeOrder(order, rounds);
    const next = league.draft_status === 'drafting' ? slots[picks.length] : undefined;
    const all = await this.playersOrEmpty();
    const players: Record<string, PlayerInfo> = {};
    for (const p of picks) {
      const info = all.get(p.player_id);
      if (info) players[p.player_id] = info;
    }
    return {
      status: league.draft_status,
      rounds,
      order,
      picks: picks.map((p) => ({
        pickNo: p.pick_no,
        round: Math.ceil(p.pick_no / Math.max(order.length, 1)),
        teamId: p.team_id,
        playerId: p.player_id,
        madeAt: p.made_at,
      })),
      onClock: next ? { pickNo: next.pickNo, round: next.round, teamId: next.teamId } : null,
      players,
    };
  }

  setDraftOrder(leagueId: string, actor: Actor, order: number[] | 'random'): void {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    if (league.draft_status !== 'pre') throw conflict('The draft order is set once the draft starts.');
    const ids = this.teams(leagueId).map((t) => t.id);
    const next = order === 'random' ? shuffle(ids) : order;
    if (next.length !== ids.length || new Set(next).size !== ids.length || !next.every((id) => ids.includes(id))) {
      throw badRequest('The draft order must list every team exactly once.');
    }
    const update = this.db.prepare('UPDATE teams SET draft_slot = ? WHERE id = ?');
    this.db.transaction(() => next.forEach((id, i) => update.run(i + 1, id)))();
  }

  startDraft(leagueId: string, actor: Actor): void {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    if (league.draft_status !== 'pre') throw conflict('The draft has already started.');
    const teams = this.teams(leagueId);
    if (teams.length < 2) throw conflict('You need at least two teams to draft.');
    if (this.rosterCount(leagueId) > 0) throw conflict('Rosters were already imported, so there’s nothing to draft.');
    this.db.transaction(() => {
      // Give any team without a slot one at the end, keeping the current order.
      const update = this.db.prepare('UPDATE teams SET draft_slot = ? WHERE id = ?');
      teams.forEach((t, i) => update.run(i + 1, t.id));
      // Bench size follows the real league size unless the commissioner fixed it.
      const bench = league.bench_auto === 1 ? defaultBenchSlots(teams.length) : league.bench_slots;
      this.db.prepare(`UPDATE leagues SET draft_status = 'drafting', bench_slots = ? WHERE id = ?`).run(bench, leagueId);
    })();
  }

  async makePick(leagueId: string, actor: Actor, playerId: string): Promise<void> {
    if (actor.teamId == null) throw forbidden('Sign in to your team first.');
    const league = this.league(leagueId);
    if (league.draft_status !== 'drafting') throw conflict('The draft isn’t running.');
    const state = await this.draftState(leagueId);
    const clock = state.onClock;
    if (!clock) throw conflict('The draft is over.');
    if (clock.teamId !== actor.teamId && !actor.isCommissioner) throw forbidden('It’s not your pick.');
    const players = await this.players();
    if (!players.has(playerId)) throw badRequest('Unknown player.');
    if (this.db.prepare('SELECT 1 FROM roster_players WHERE league_id = ? AND player_id = ?').get(leagueId, playerId)) {
      throw conflict('That player has already been drafted.');
    }
    const total = state.rounds * state.order.length;
    this.db.transaction(() => {
      const at = nowIso();
      this.db
        .prepare('INSERT INTO draft_picks (league_id, pick_no, team_id, player_id, made_at) VALUES (?, ?, ?, ?, ?)')
        .run(leagueId, clock.pickNo, clock.teamId, playerId, at);
      this.db
        .prepare(`INSERT INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at) VALUES (?, ?, ?, 'draft', ?)`)
        .run(leagueId, clock.teamId, playerId, at);
      if (clock.pickNo >= total) this.db.prepare(`UPDATE leagues SET draft_status = 'complete' WHERE id = ?`).run(leagueId);
    })();
  }

  undoPick(leagueId: string, actor: Actor): void {
    if (!actor.isCommissioner) throw forbidden();
    const league = this.league(leagueId);
    if (league.draft_status === 'pre') throw conflict('The draft hasn’t started.');
    const last = this.db
      .prepare('SELECT pick_no, team_id, player_id FROM draft_picks WHERE league_id = ? ORDER BY pick_no DESC LIMIT 1')
      .get(leagueId) as { pick_no: number; team_id: number; player_id: string } | undefined;
    if (!last) throw conflict('No picks to undo.');
    if (league.draft_status === 'complete' && this.db.prepare('SELECT 1 FROM transactions WHERE league_id = ?').get(leagueId)) {
      throw conflict('Players have moved since the draft ended, so picks can’t be undone.');
    }
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM draft_picks WHERE league_id = ? AND pick_no = ?').run(leagueId, last.pick_no);
      this.db
        .prepare(`DELETE FROM roster_players WHERE league_id = ? AND team_id = ? AND player_id = ? AND acquired_via = 'draft'`)
        .run(leagueId, last.team_id, last.player_id);
      this.db.prepare(`UPDATE leagues SET draft_status = 'drafting' WHERE id = ?`).run(leagueId);
    })();
  }

  // ----------------------------------------------------------- free agency

  async transact(
    leagueId: string,
    actor: Actor,
    teamId: number,
    addPlayerId: string | null,
    dropPlayerId: string | null,
  ): Promise<void> {
    this.requireOwnerOrCommish(actor, teamId);
    const league = this.league(leagueId);
    this.team(leagueId, teamId);
    if (!addPlayerId && !dropPlayerId) throw badRequest('Pick a player to add or drop.');
    if (league.draft_status !== 'complete') throw conflict('Free agency opens after the draft.');
    if (league.allow_free_agency !== 1 && !actor.isCommissioner) throw conflict('Free agency is turned off in this league.');

    const players = await this.players();
    const roster = this.rosterIds(teamId).map((r) => r.player_id);
    if (dropPlayerId && !roster.includes(dropPlayerId)) throw badRequest('That player isn’t on this roster.');
    if (addPlayerId) {
      if (!players.has(addPlayerId)) throw badRequest('Unknown player.');
      const owner = this.db.prepare('SELECT team_id FROM roster_players WHERE league_id = ? AND player_id = ?').get(leagueId, addPlayerId);
      if (owner) throw conflict('That player is already on a roster.');
      const after = roster.length + 1 - (dropPlayerId ? 1 : 0);
      if (after > rosterSize(league.bench_slots)) throw conflict('Your roster is full — choose a player to drop.');
    }

    // History first: freeze any locked week that still relies on carry-over.
    this.snapshotLockedWeeks(league, players);
    this.db.transaction(() => {
      const at = nowIso();
      if (dropPlayerId) this.db.prepare('DELETE FROM roster_players WHERE league_id = ? AND player_id = ?').run(leagueId, dropPlayerId);
      if (addPlayerId) {
        this.db
          .prepare(`INSERT INTO roster_players (league_id, team_id, player_id, acquired_via, acquired_at) VALUES (?, ?, ?, 'free_agent', ?)`)
          .run(leagueId, teamId, addPlayerId, at);
      }
      const type = addPlayerId && dropPlayerId ? 'add_drop' : addPlayerId ? 'add' : 'drop';
      this.db
        .prepare('INSERT INTO transactions (league_id, team_id, type, add_player_id, drop_player_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(leagueId, teamId, type, addPlayerId, dropPlayerId, at);
    })();
  }

  async transactions(leagueId: string) {
    this.league(leagueId);
    const rows = this.db
      .prepare('SELECT * FROM transactions WHERE league_id = ? ORDER BY id DESC LIMIT 200')
      .all(leagueId) as { id: number; team_id: number; type: string; add_player_id: string | null; drop_player_id: string | null; created_at: string }[];
    const all = await this.playersOrEmpty();
    const players: Record<string, PlayerInfo> = {};
    for (const r of rows) {
      for (const id of [r.add_player_id, r.drop_player_id]) if (id && all.has(id)) players[id] = all.get(id)!;
    }
    return {
      transactions: rows.map((r) => ({
        id: r.id,
        teamId: r.team_id,
        type: r.type,
        addPlayerId: r.add_player_id,
        dropPlayerId: r.drop_player_id,
        createdAt: r.created_at,
      })),
      players,
    };
  }

  async searchPlayers(leagueId: string, opts: { q?: string; position?: string; available?: boolean; limit?: number }) {
    this.league(leagueId);
    const players = await this.players();
    const owners = new Map(
      (this.db.prepare('SELECT player_id, team_id FROM roster_players WHERE league_id = ?').all(leagueId) as {
        player_id: string;
        team_id: number;
      }[]).map((r) => [r.player_id, r.team_id]),
    );
    const q = opts.q?.trim().toLowerCase();
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const out: (PlayerInfo & { teamId: number | null })[] = [];
    const sorted = [...players.values()].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name));
    for (const p of sorted) {
      if (opts.position && !p.positions.includes(opts.position)) continue;
      if (q && !p.name.toLowerCase().includes(q) && p.team?.toLowerCase() !== q) continue;
      const teamId = owners.get(p.id) ?? null;
      if (opts.available && teamId != null) continue;
      // Without a search, hide players who aren't on an NFL team.
      if (!q && !p.team) continue;
      out.push({ ...p, teamId });
      if (out.length >= limit) break;
    }
    return out;
  }

  // ---------------------------------------------------------------- scoring

  private finalSince(week: WeekInfo): number | null {
    return week.lockAt ? Date.parse(week.lockAt) + WEEK_FINAL_AFTER_MS : null;
  }

  private async lockedWeekStats(league: LeagueRow, weeks: WeekInfo[]) {
    const warnings: string[] = [];
    const stats = new Map<number, Record<string, Record<string, number | null | undefined>>>();
    await Promise.all(
      weeks
        .filter((w) => w.locked)
        .map(async (w) => {
          try {
            const res = await this.sleeper.getWeekStats(league.season, w.week, this.finalSince(w));
            stats.set(w.week, res.stats);
            if (res.stale) warnings.push(`${w.label}: showing saved stats — Sleeper couldn’t be reached.`);
          } catch (err) {
            stats.set(w.week, {});
            warnings.push(`${w.label}: no stats yet (${(err as Error).message}).`);
          }
        }),
    );
    return { stats, warnings };
  }

  async scores(leagueId: string): Promise<ScoresResponse> {
    const league = this.league(leagueId);
    const scoring = this.scoring(league);
    const weeks = this.weeks(league);
    const teams = this.teams(leagueId);
    let players: Map<string, PlayerInfo>;
    const warnings: string[] = [];
    try {
      players = await this.players();
    } catch (err) {
      players = new Map();
      warnings.push(`Player data unavailable: ${(err as Error).message}`);
    }
    this.snapshotLockedWeeks(league, players);
    const { stats, warnings: statWarnings } = await this.lockedWeekStats(league, weeks);
    warnings.push(...statWarnings);

    const teamWeeks: TeamWeekScore[] = [];
    const usedPlayers: Record<string, PlayerInfo> = {};
    for (const team of teams) {
      const lineups = this.effectiveLineups(league, team.id, players);
      for (const w of weeks) {
        const slots = lineups.get(w.week)!.slots;
        const weekStats = stats.get(w.week);
        const starters = slots.map((playerId, slot) => {
          if (playerId && players.has(playerId)) usedPlayers[playerId] = players.get(playerId)!;
          const p = playerId ? players.get(playerId) : undefined;
          const points = w.locked && playerId ? computePoints(weekStats?.[playerId], scoring, p?.positions ?? []) : 0;
          return { slot, playerId, points };
        });
        teamWeeks.push({
          teamId: team.id,
          week: w.week,
          total: roundPoints(starters.reduce((s, x) => s + x.points, 0)),
          starters,
        });
      }
    }

    const standings = teams
      .map((team) => {
        const rows = teamWeeks.filter((tw) => tw.teamId === team.id);
        const byWeek: Record<number, number> = {};
        rows.forEach((r) => (byWeek[r.week] = r.total));
        return { teamId: team.id, total: roundPoints(rows.reduce((s, r) => s + r.total, 0)), weeks: byWeek, rank: 0 };
      })
      .sort((a, b) => b.total - a.total);
    standings.forEach((row, i) => {
      row.rank = i > 0 && standings[i - 1].total === row.total ? standings[i - 1].rank : i + 1;
    });

    const now = this.now().getTime();
    return {
      standings,
      weeks: weeks.map((w) => {
        const final = this.finalSince(w);
        return { week: w.week, label: w.label, locked: w.locked, live: w.locked && (final == null || now < final) };
      }),
      teamWeeks,
      players: usedPlayers,
      warnings,
      updatedAt: nowIso(),
    };
  }

  async teamDetail(leagueId: string, teamId: number, actor: Actor): Promise<TeamDetail> {
    const league = this.league(leagueId);
    const team = this.team(leagueId, teamId);
    const scoring = this.scoring(league);
    const players = await this.playersOrEmpty();
    this.snapshotLockedWeeks(league, players);
    const weeks = this.weeks(league);
    const { stats } = await this.lockedWeekStats(league, weeks);
    const lineups = this.effectiveLineups(league, teamId, players);
    const rosterRows = this.rosterIds(teamId);

    const known: Record<string, PlayerInfo> = {};
    const remember = (id: string | null) => {
      if (id && players.has(id)) known[id] = players.get(id)!;
    };
    const roster: RosterPlayer[] = rosterRows.map((r) => {
      remember(r.player_id);
      const p = players.get(r.player_id);
      return {
        ...(p ?? { id: r.player_id, name: `Player ${r.player_id}`, position: '?', positions: [], team: null, status: null, injury: null, rank: null }),
        acquiredVia: r.acquired_via,
      };
    });

    const views: TeamWeekView[] = weeks.map((w) => {
      const { slots, explicit } = lineups.get(w.week)!;
      slots.forEach(remember);
      const points: Record<string, number> = {};
      if (w.locked) {
        const ids = new Set([...rosterRows.map((r) => r.player_id), ...slots.filter((s): s is string => s != null)]);
        for (const id of ids) points[id] = computePoints(stats.get(w.week)?.[id], scoring, players.get(id)?.positions ?? []);
      }
      const total = roundPoints(slots.reduce((s, id) => s + (id ? (points[id] ?? 0) : 0), 0));
      return { week: w.week, label: w.label, locked: w.locked, slots, explicit, points, total };
    });

    return {
      team: this.toTeamSummary(team),
      roster,
      weeks: views,
      canEdit: actor.teamId === teamId || actor.isCommissioner,
      players: known,
    };
  }
}

