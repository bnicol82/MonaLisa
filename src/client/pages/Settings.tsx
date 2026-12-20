import { useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toast';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, Field, Segmented, TeamAvatar } from '../components/ui';
import type { Meta } from './CreateLeague';
import { FINAL_WEEK, defaultLockTime, weekLabel } from '../../shared/weeks';
import { MAX_BENCH_SLOTS, MAX_TEAMS, MIN_TEAMS, STARTER_COUNT, defaultBenchSlots } from '../../shared/rules';
import { toLocalInput } from '../format';
import { DEFAULT_WAIVERS, WAIVER_TIME_ZONES, WEEKDAYS, fmtHour, type WaiverSettings } from '../../shared/waivers';
import type { LockMode, WaiverState } from '../../shared/types';
import { TRADE_MODES, TRADE_MODE_LABELS, TRADE_REVIEW_HOURS, type TradeMode } from '../../shared/trades';

export function SettingsPage() {
  const { league, reload } = useLeague();
  const meta = useApi<Meta>('/meta');

  if (!league.isCommissioner) return <p className="muted">Only the commissioner can change settings.</p>;
  return (
    <div className="stack">
      <LeagueSettings />
      {league.allowFreeAgency && <WaiverSettingsCard />}
      <TradeSettingsCard />
      <LockTimes />
      <ScoringSettings presets={meta.data?.scoringPresets ?? []} defaultPreset={meta.data?.defaultScoringPreset ?? 'mona_lisa'} />
      <TeamsAdmin />
      <p className="muted small">
        Changes apply immediately for everyone. <button className="btn btn-link btn-small" onClick={() => void reload()}>Refresh</button>
      </p>
    </div>
  );
}

function LeagueSettings() {
  const { league, reload } = useLeague();
  const anyLocked = league.weeks.some((w) => w.locked);
  const preDraft = league.draftStatus === 'pre';
  const [name, setName] = useState(league.name);
  const [startWeek, setStartWeek] = useState(league.startWeek);
  const [maxTeams, setMaxTeams] = useState(league.maxTeams);
  const [benchAuto, setBenchAuto] = useState(league.benchAuto);
  const [bench, setBench] = useState(league.benchSlots);
  const [fa, setFa] = useState(league.allowFreeAgency);
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const effectiveBench = benchAuto ? defaultBenchSlots(maxTeams) : bench;

  return (
    <Card title="League">
      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api(`/leagues/${league.id}`, {
              method: 'PATCH',
              body: {
                name,
                allowFreeAgency: fa,
                ...(anyLocked ? {} : { startWeek }),
                ...(preDraft ? { maxTeams, benchSlots: benchAuto ? null : bench } : {}),
              },
            });
            await reload();
            setSaved(true);
            window.setTimeout(() => setSaved(false), 2000);
          });
        }}
      >
        <div className="form-grid">
          <Field label="League name">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </Field>
          <Field label="Start week" hint={anyLocked ? 'Locked once the first week kicks off.' : undefined}>
            <select value={startWeek} disabled={anyLocked} onChange={(e) => setStartWeek(Number(e.target.value))}>
              {Array.from({ length: FINAL_WEEK }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  {weekLabel(w)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Managers" hint={preDraft ? `Max ${MAX_TEAMS}. ${league.teams.length} joined.` : 'Set when the draft started.'}>
            <select value={maxTeams} disabled={!preDraft} onChange={(e) => setMaxTeams(Number(e.target.value))}>
              {Array.from({ length: MAX_TEAMS - MIN_TEAMS + 1 }, (_, i) => i + MIN_TEAMS).map((n) => (
                <option key={n} value={n} disabled={n < league.teams.length}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bench spots" hint={`${STARTER_COUNT} starters + ${effectiveBench} bench = ${STARTER_COUNT + effectiveBench} per team.`}>
            <div className="row">
              <select value={benchAuto ? 'auto' : 'custom'} disabled={!preDraft} onChange={(e) => setBenchAuto(e.target.value === 'auto')}>
                <option value="auto">Automatic ({defaultBenchSlots(maxTeams)})</option>
                <option value="custom">Custom</option>
              </select>
              {!benchAuto && (
                <input type="number" className="w-sm" min={0} max={MAX_BENCH_SLOTS} value={bench} disabled={!preDraft} onChange={(e) => setBench(Number(e.target.value))} />
              )}
            </div>
          </Field>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={fa} onChange={(e) => setFa(e.target.checked)} />
          Allow free-agent pickups after the draft
        </label>
        <ErrorNote error={action.error} />
        <div className="row end">
          {saved && <span className="muted small">Saved</span>}
          <button className="btn btn-gold" disabled={action.busy}>
            Save league settings
          </button>
        </div>
      </form>
    </Card>
  );
}

function WaiverSettingsCard() {
  const { league, reload } = useLeague();
  const state = useApi<WaiverState>(`/leagues/${league.id}/waivers`);
  const [form, setForm] = useState<WaiverSettings>(DEFAULT_WAIVERS);
  const action = useAction();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (state.data) setForm(state.data.settings);
  }, [state.data]);

  const set = <K extends keyof WaiverSettings>(key: K, value: WaiverSettings[K]) => setForm((f) => ({ ...f, [key]: value }));
  const hours = Array.from({ length: 25 }, (_, h) => h);
  const weekly = form.mode === 'waivers';

  return (
    <Card title="Waivers">
      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api(`/leagues/${league.id}`, { method: 'PATCH', body: { waivers: form } });
            await Promise.all([reload(), state.reload()]);
            setSaved(true);
            window.setTimeout(() => setSaved(false), 2000);
          });
        }}
      >
        <p className="muted small" style={{ margin: 0 }}>
          With weekly waivers, rosters lock after the draft. Once a week’s games are done, teams take turns picking up players,
          lowest season points first. The commissioner can always add or drop for any team.
        </p>
        <div className="form-grid">
          <Field label="Pickups">
            <select value={form.mode} onChange={(e) => set('mode', e.target.value as WaiverSettings['mode'])}>
              <option value="waivers">Weekly waivers (take turns)</option>
              <option value="open">Open (first come, first served)</option>
            </select>
          </Field>
          {weekly && (
            <>
              <Field label="Time per team">
                <select value={form.hoursPerTurn} onChange={(e) => set('hoursPerTurn', Number(e.target.value))}>
                  {[1, 2, 3, 4, 6, 8, 12, 24].map((h) => (
                    <option key={h} value={h}>
                      {h} hour{h === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Clock runs from" hint="Turns run back to back in these hours. A turn that won’t finish before the clock stops starts the next morning.">
                <div className="row">
                  <select aria-label="Clock starts" value={form.dayStartHour} onChange={(e) => set('dayStartHour', Number(e.target.value))}>
                    {hours.slice(0, 24).map((h) => (
                      <option key={h} value={h} disabled={h >= form.dayEndHour}>
                        {fmtHour(h)}
                      </option>
                    ))}
                  </select>
                  <span className="muted small">to</span>
                  <select aria-label="Clock stops" value={form.dayEndHour} onChange={(e) => set('dayEndHour', Number(e.target.value))}>
                    {hours.slice(1).map((h) => (
                      <option key={h} value={h} disabled={h <= form.dayStartHour}>
                        {fmtHour(h)}
                      </option>
                    ))}
                  </select>
                </div>
              </Field>
              <Field label="Time zone">
                <select value={form.timeZone} onChange={(e) => set('timeZone', e.target.value)}>
                  {WAIVER_TIME_ZONES.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.label} ({z.abbr})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Waivers open" hint="Each week, after that week’s games.">
                <div className="row">
                  <select aria-label="Day waivers open" value={form.openDay} onChange={(e) => set('openDay', Number(e.target.value))}>
                    {WEEKDAYS.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Hour waivers open" value={form.openHour} onChange={(e) => set('openHour', Number(e.target.value))}>
                    {hours.slice(0, 24).map((h) => (
                      <option key={h} value={h}>
                        {fmtHour(h)}
                      </option>
                    ))}
                  </select>
                </div>
              </Field>
              <Field label="Turns per team">
                <select value={form.rounds} onChange={(e) => set('rounds', Number(e.target.value))}>
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? 'One pickup a week' : `${n} times through the order`}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
        <ErrorNote error={action.error ?? state.error} />
        <div className="row end">
          {saved && <span className="muted small">Saved</span>}
          <button className="btn btn-gold" disabled={action.busy || !state.data}>
            Save waiver settings
          </button>
        </div>
      </form>
    </Card>
  );
}

function LockTimes() {
  const { league, reload } = useLeague();
  const [values, setValues] = useState<Record<number, string>>({});
  const action = useAction();

  useEffect(() => {
    setValues(Object.fromEntries(league.weeks.map((w) => [w.week, toLocalInput(w.weekLockAt)])));
  }, [league.weeks]);

  const save = (locks: { week: number; lockAt: string | null }[]) =>
    action.run(async () => {
      await api(`/leagues/${league.id}/locks`, { method: 'PUT', body: { locks } });
      await reload();
    });
  const setMode = (lockMode: LockMode) =>
    action.run(async () => {
      await api(`/leagues/${league.id}`, { method: 'PATCH', body: { lockMode } });
      await reload();
    });
  const perGame = league.lockMode === 'game';

  return (
    <Card title="Lineup locks" actions={<span className="muted small">Times are in your time zone</span>}>
      <Segmented
        label="When players lock"
        fill
        value={league.lockMode}
        onChange={(v) => void setMode(v)}
        options={[
          { value: 'game', label: 'At each kickoff' },
          { value: 'week', label: 'All at once' },
        ]}
      />
      <p className="muted small">
        {perGame
          ? 'Each player locks when his own game kicks off (times come from the NFL schedule), so a Sunday starter can still be swapped for a Monday night player. The times below are only used if the schedule can’t be loaded.'
          : 'Every lineup locks at the week’s lock time below. Defaults are each week’s first kickoff — adjust them if the schedule changes.'}{' '}
        Weeks are scored once they start.
      </p>
      <ul className="slot-list">
        {league.weeks.map((w) => (
          <li key={w.week} className="slot-row wrap">
            <span className="slot-label">{w.label}</span>
            <input
              type="datetime-local"
              value={values[w.week] ?? ''}
              onChange={(e) => setValues({ ...values, [w.week]: e.target.value })}
            />
            <span className="row">
              <button
                className="btn btn-small btn-ghost"
                disabled={action.busy}
                onClick={() => void save([{ week: w.week, lockAt: values[w.week] ? new Date(values[w.week]).toISOString() : null }])}
              >
                Save
              </button>
              <button
                className="btn btn-small btn-link"
                disabled={action.busy}
                onClick={() => void save([{ week: w.week, lockAt: defaultLockTime(league.season, w.week).toISOString() }])}
              >
                Default
              </button>
              {!w.locked && !perGame && (
                <button className="btn btn-small btn-link" disabled={action.busy} onClick={() => void save([{ week: w.week, lockAt: new Date().toISOString() }])}>
                  Lock now
                </button>
              )}
              {w.locked && <span className="badge">Locked</span>}
            </span>
          </li>
        ))}
      </ul>
      <ErrorNote error={action.error} />
    </Card>
  );
}

function ScoringSettings({ presets, defaultPreset }: { presets: { key: string; label: string }[]; defaultPreset: string }) {
  const { league, reload } = useLeague();
  const [sleeperId, setSleeperId] = useState(league.sleeperLeagueId ?? '');
  const [preset, setPreset] = useState(defaultPreset);
  const action = useAction();
  const run = (body: object) =>
    action.run(async () => {
      await api(`/leagues/${league.id}/scoring`, { body });
      await reload();
    });

  return (
    <Card title="Scoring & Sleeper">
      <p>
        Current scoring:{' '}
        <strong>
          {league.scoringSource.startsWith('sleeper:')
            ? `Sleeper league ${league.scoringSource.slice(8)}`
            : (presets.find((p) => `preset:${p.key}` === league.scoringSource)?.label ?? league.scoringSource)}
        </strong>{' '}
        ·{' '}
        {Object.keys(league.scoring).length} rules (see the Rules tab).
      </p>
      <div className="row wrap">
        <input placeholder="Sleeper league ID" value={sleeperId} onChange={(e) => setSleeperId(e.target.value.trim())} />
        <button className="btn" disabled={action.busy || !sleeperId} onClick={() => void run({ sleeperLeagueId: sleeperId })}>
          {league.sleeperLeagueId === sleeperId ? 'Re-sync scoring from Sleeper' : 'Use this Sleeper league’s scoring'}
        </button>
      </div>
      <div className="row wrap">
        <select value={preset} onChange={(e) => setPreset(e.target.value)}>
          {presets.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <button className="btn btn-ghost" disabled={action.busy} onClick={() => void run({ preset })}>
          Use preset instead
        </button>
      </div>
      {league.sleeperLeagueId && league.draftStatus !== 'drafting' && (
        <div className="row wrap">
          <button
            className="btn btn-ghost"
            disabled={action.busy}
            onClick={() => {
              if (!window.confirm('Replace every roster with the players from the linked Sleeper league? Teams are matched by Sleeper manager.')) return;
              void action.run(async () => {
                const res = await api<{ imported: number; skipped: string[] }>(`/leagues/${league.id}/rosters/import-sleeper`, { body: {} });
                window.alert(`Imported ${res.imported} players.${res.skipped.length ? `\nSkipped: ${res.skipped.join(', ')}` : ''}`);
                await reload();
              });
            }}
          >
            Import rosters from Sleeper
          </button>
          <span className="muted small">Skips the draft; teams are matched to Sleeper managers.</span>
        </div>
      )}
      <ErrorNote error={action.error} />
    </Card>
  );
}

function TeamsAdmin() {
  const { league, reload } = useLeague();
  const action = useAction();
  const [newName, setNewName] = useState('');
  const [newManager, setNewManager] = useState('');
  const [assigning, setAssigning] = useState<number | null>(null);
  const [username, setUsername] = useState('');
  const toast = useToast();
  const open = league.maxTeams - league.teams.length;
  const canAdd = league.draftStatus === 'pre' && open > 0;
  const run = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      await reload();
    });
  return (
    <Card title="Teams">
      <p className="small muted">
        <strong>Assign</strong> puts a team straight into a manager’s Mona Lisa account: type their username (they make an
        account first, from the invite link or the home page). Someone locked out? <strong>Unlink</strong> signs their team
        out everywhere so it can be assigned or claimed again. Rosters and points always stay put.{' '}
        {league.isHeadCommissioner && (
          <>
            A <strong>co-commissioner</strong> gets the same powers as you, except naming co-commissioners.
          </>
        )}
      </p>
      <ul className="list">
        {league.teams.map((t) => (
          <li key={t.id} className="list-row wrap">
            <TeamAvatar team={t} />
            <div className="grow team-admin-info">
              <strong>{t.name}</strong>
              <div className="muted small">
                {t.managerName} · {t.hasAccount ? 'signs in with an account' : t.claimed ? 'signs in with a team PIN' : 'waiting to be claimed'}
                {t.isCommissioner ? ' · commissioner' : t.isCoCommissioner ? ' · co-commissioner' : ''}
              </div>
            </div>
            {!t.isCommissioner && (
              <button
                className="btn btn-small"
                disabled={action.busy}
                onClick={() => {
                  setAssigning(assigning === t.id ? null : t.id);
                  setUsername('');
                  action.setError(null);
                }}
              >
                {t.claimed ? 'Reassign' : 'Assign'}
              </button>
            )}
            {league.isHeadCommissioner && !t.isCommissioner && (t.claimed || t.isCoCommissioner) && (
              <button
                className={`btn btn-small ${t.isCoCommissioner ? 'btn-ghost' : ''}`}
                disabled={action.busy}
                title={t.isCoCommissioner ? 'Take back co-commissioner powers' : 'Let this manager help run the league'}
                onClick={() => {
                  const on = !t.isCoCommissioner;
                  if (
                    on &&
                    !window.confirm(
                      `Make ${t.managerName} a co-commissioner? They can change settings, run the draft and waivers, review trades and manage rosters. Only you can name co-commissioners.`,
                    )
                  )
                    return;
                  void run(async () => {
                    await api(`/leagues/${league.id}/teams/${t.id}/co-commissioner`, { body: { on } });
                    toast(on ? `${t.managerName} is a co-commissioner` : `${t.managerName} is no longer a co-commissioner`, on ? '🎩' : '👋');
                  });
                }}
              >
                {t.isCoCommissioner ? 'Remove co-commish' : 'Make co-commish'}
              </button>
            )}
            {!t.isCommissioner && t.claimed && (
              <button
                className="btn btn-small btn-ghost"
                disabled={action.busy}
                onClick={() => {
                  if (window.confirm(`Unlink ${t.name} from its manager? They’ll claim it again from the invite link.`)) {
                    void run(() => api(`/leagues/${league.id}/teams/${t.id}/release`, { body: {} }));
                  }
                }}
              >
                Unlink
              </button>
            )}
            {!t.isCommissioner && league.draftStatus === 'pre' && (
              <button
                className="btn btn-small btn-link danger"
                disabled={action.busy}
                onClick={() => {
                  if (window.confirm(`Remove ${t.name} from the league?`)) {
                    void run(() => api(`/leagues/${league.id}/teams/${t.id}`, { method: 'DELETE' }));
                  }
                }}
              >
                Remove
              </button>
            )}
            {assigning === t.id && (
              <form
                className="row assign-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = username.trim();
                  if (!name) return;
                  if (t.claimed && !window.confirm(`${t.name} belongs to someone now. Give it to ${name} instead? They’ll be signed out of it.`)) return;
                  void run(async () => {
                    await api(`/leagues/${league.id}/teams/${t.id}/assign`, { body: { username: name } });
                    setAssigning(null);
                    setUsername('');
                    toast(`${t.name} is now ${name}’s team`, '✅');
                  });
                }}
              >
                <input
                  className="grow"
                  aria-label={`Username for ${t.name}`}
                  placeholder="Their Mona Lisa username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoFocus
                  maxLength={40}
                />
                <button className="btn btn-small btn-gold" disabled={action.busy || !username.trim()}>
                  Assign
                </button>
                {action.error && (
                  <div style={{ flexBasis: '100%' }}>
                    <ErrorNote error={action.error} />
                  </div>
                )}
              </form>
            )}
          </li>
        ))}
      </ul>
      {canAdd && (
        <div className="stack-sm" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
          <strong>Add a team ({open} open spot{open === 1 ? '' : 's'})</strong>
          <p className="small muted">
            For a manager who isn’t on the app yet, or practice teams for a test draft. You can draft for them, and a real
            manager can claim one later from the invite link with <em>This is me</em>.
          </p>
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              void run(async () => {
                await api(`/leagues/${league.id}/teams`, { body: { name: newName, managerName: newManager || undefined } });
                setNewName('');
                setNewManager('');
              });
            }}
          >
            <input aria-label="New team name" placeholder="Team name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
            <input aria-label="Manager name" placeholder="Manager (optional)" value={newManager} onChange={(e) => setNewManager(e.target.value)} maxLength={60} />
            <button className="btn btn-small" disabled={action.busy || !newName.trim()}>
              Add team
            </button>
          </form>
          <button
            className="btn btn-gold btn-block"
            disabled={action.busy}
            onClick={() => {
              if (window.confirm(`Fill all ${open} open spot${open === 1 ? '' : 's'} with practice teams?`)) {
                void run(() => api(`/leagues/${league.id}/teams`, { body: { fill: true } }));
              }
            }}
          >
            Fill open spots with practice teams
          </button>
        </div>
      )}
      {assigning == null && <ErrorNote error={action.error} />}
    </Card>
  );
}

/** Trades: off, through as soon as accepted, commissioner approval, or a league veto vote. */
function TradeSettingsCard() {
  const { league, reload } = useLeague();
  const action = useAction();
  const setMode = (tradeMode: TradeMode) =>
    action.run(async () => {
      await api(`/leagues/${league.id}`, { method: 'PATCH', body: { tradeMode } });
      await reload();
    });
  return (
    <Card title="Trades">
      <Field label="How trades work">
        <select value={league.tradeMode} disabled={action.busy} onChange={(e) => void setMode(e.target.value as TradeMode)}>
          {TRADE_MODES.map((m) => (
            <option key={m} value={m}>
              {TRADE_MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </Field>
      <p className="muted small">
        {league.tradeMode === 'off'
          ? 'Managers can’t trade with each other.'
          : league.tradeMode === 'open'
            ? 'A trade goes through the moment the other manager accepts it.'
            : league.tradeMode === 'commissioner'
              ? 'After the other manager accepts, the trade waits for you to approve or veto it (Trades, in the menu).'
              : `After the other manager accepts, the rest of the league has ${TRADE_REVIEW_HOURS} hours to vote. If most of them vote to veto, the trade is off; otherwise it goes through. You can still approve or veto it yourself.`}
      </p>
      <ErrorNote error={action.error} />
    </Card>
  );
}
