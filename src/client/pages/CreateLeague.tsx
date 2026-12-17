import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { Card, ErrorNote, Field, Loading } from '../components/ui';
import type { SleeperLeaguePreview, SleeperLeagueSummary } from '../../shared/types';
import { ScoringTable } from '../components/ScoringTable';
import { AccountGate } from '../components/AccountForms';
import { useAccount } from '../account';

export interface Meta {
  starterSlots: { id: string; label: string; eligible: string[] }[];
  startWeeks: { week: number; label: string }[];
  defaultStartWeek: number;
  minTeams: number;
  maxTeams: number;
  maxBenchSlots: number;
  defaultBenchByTeams: Record<number, number>;
  scoringPresets: { key: string; label: string }[];
  defaultScoringPreset: string;
  currentSeason: number;
}

interface SleeperLookup {
  user: { userId: string; username: string; displayName: string; avatar: string | null };
  season: number;
  leagues: SleeperLeagueSummary[];
}

const USERNAME_KEY = 'monalisa.sleeperUsername';

export function CreateLeaguePage() {
  const meta = useApi<Meta>('/meta');
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [useSleeper, setUseSleeper] = useState(params.get('sleeper') === '1');
  const [username, setUsername] = useState(() => localStorage.getItem(USERNAME_KEY) ?? '');
  const [lookup, setLookup] = useState<SleeperLookup | null>(null);
  const [preview, setPreview] = useState<SleeperLeaguePreview | null>(null);
  const [importMembers, setImportMembers] = useState(true);
  const [importRosters, setImportRosters] = useState(false);
  const [mySleeperUserId, setMySleeperUserId] = useState<string>('');

  const [name, setName] = useState('Mona Lisa');
  const [season, setSeason] = useState<number | null>(null);
  const [startWeek, setStartWeek] = useState<number | null>(null);
  const [maxTeams, setMaxTeams] = useState(8);
  const [benchMode, setBenchMode] = useState<'auto' | 'custom'>('auto');
  const [benchCustom, setBenchCustom] = useState(2);
  const [preset, setPreset] = useState<string | null>(null);
  const [allowFreeAgency, setAllowFreeAgency] = useState(true);
  const [teamName, setTeamName] = useState('');
  const [managerName, setManagerName] = useState('');
  const { account, loading: accountLoading } = useAccount();
  useEffect(() => {
    if (account) setManagerName((n) => n || account.username);
  }, [account?.username]); // eslint-disable-line react-hooks/exhaustive-deps

  const find = useAction();
  const pick = useAction();
  const submit = useAction();

  useEffect(() => {
    if (meta.data) {
      setSeason((s) => s ?? meta.data!.currentSeason);
      setStartWeek((w) => w ?? meta.data!.defaultStartWeek);
      setPreset((p) => p ?? meta.data!.defaultScoringPreset);
    }
  }, [meta.data]);

  const autoBench = meta.data?.defaultBenchByTeams[maxTeams] ?? 2;
  const benchSlots = benchMode === 'auto' ? autoBench : benchCustom;
  const starters = meta.data?.starterSlots.length ?? 4;

  const members = preview?.members ?? [];
  const importingMembers = Boolean(preview && importMembers && members.length > 0);
  const me = members.find((m) => m.userId === mySleeperUserId);

  const findLeagues = () =>
    find.run(async () => {
      setPreview(null);
      const res = await api<SleeperLookup>(
        `/sleeper/leagues?username=${encodeURIComponent(username.trim())}&season=${season ?? ''}`,
      );
      localStorage.setItem(USERNAME_KEY, username.trim());
      setLookup(res);
      const mona = res.leagues.find((l) => /mona\s*lisa/i.test(l.name));
      if (mona) await choose(mona.leagueId, res.user.userId);
    });

  const choose = (leagueId: string, myUserId = lookup?.user.userId) =>
    pick.run(async () => {
      const p = await api<SleeperLeaguePreview>(`/sleeper/league/${leagueId}`);
      setPreview(p);
      setName(p.name);
      // Sleeper leagues start in week 1, so the Mona Lisa start week (default 16) is kept.
      setMaxTeams(Math.min(meta.data?.maxTeams ?? 8, Math.max(meta.data?.minTeams ?? 2, p.members.length || p.totalRosters)));
      const mine = p.members.find((m) => m.userId === myUserId);
      setMySleeperUserId(mine?.userId ?? p.members[0]?.userId ?? '');
      if (mine) {
        setTeamName((t) => t || mine.teamName || `Team ${mine.displayName}`);
        setManagerName((n) => n || mine.displayName);
      }
    });

  const tooManyMembers = importingMembers && members.length > (meta.data?.maxTeams ?? 8);

  const canSubmit = useMemo(
    () => account && name.trim() && teamName.trim() && managerName.trim() && season && startWeek,
    [account, name, teamName, managerName, season, startWeek],
  );

  const create = () =>
    submit.run(async () => {
      const res = await api<{ leagueId: string }>('/leagues', {
        body: {
          name,
          season,
          startWeek,
          maxTeams,
          benchSlots: benchMode === 'auto' ? null : benchCustom,
          allowFreeAgency,
          scoringPreset: preview ? undefined : (preset ?? undefined),
          sleeperLeagueId: preview?.leagueId ?? null,
          importMembers: importingMembers,
          importRosters: importingMembers && importRosters,
          mySleeperUserId: importingMembers ? mySleeperUserId : null,
          team: { name: teamName, managerName },
        },
      });
      navigate(`/l/${res.leagueId}`);
    });

  if (!meta.data || accountLoading) return meta.error ? <ErrorNote error={meta.error} /> : <Loading />;

  return (
    <div className="stack narrow">
    <h1>Start a league</h1>
    {!account && (
      <Card title="First, your account">
        <p className="small muted">Your league lives in your Mona Lisa account: one username and PIN for all your leagues, on any device.</p>
        <AccountGate initial="signup" />
      </Card>
    )}
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) void create();
      }}
    >

      <Card
        title="Sleeper league"
        actions={
          <label className="toggle">
            <input type="checkbox" checked={useSleeper} onChange={(e) => setUseSleeper(e.target.checked)} />
            Import settings from Sleeper
          </label>
        }
      >
        {!useSleeper ? (
          <p className="muted small">
            Optional: copy scoring (and managers or rosters) from a Sleeper league. Points always come from Sleeper stats.
          </p>
        ) : (
          <div className="stack-sm">
            <div className="row wrap">
              <input
                aria-label="Sleeper username"
                placeholder="Sleeper username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <input
                aria-label="Season"
                type="number"
                className="w-sm"
                value={season ?? ''}
                onChange={(e) => setSeason(Number(e.target.value))}
              />
              <button type="button" className="btn" disabled={!username.trim() || find.busy} onClick={() => void findLeagues()}>
                {find.busy ? 'Looking…' : 'Find leagues'}
              </button>
            </div>
            <ErrorNote error={find.error || pick.error} />
            {lookup && (
              <div className="stack-sm">
                {lookup.leagues.length === 0 ? (
                  <p className="muted">
                    {lookup.user.displayName} has no Sleeper leagues in {lookup.season}.
                  </p>
                ) : (
                  <div className="chips">
                    {lookup.leagues.map((l) => (
                      <button
                        type="button"
                        key={l.leagueId}
                        className={`chip ${preview?.leagueId === l.leagueId ? 'chip-on' : ''}`}
                        onClick={() => void choose(l.leagueId)}
                      >
                        {l.name} <span className="muted">· {l.totalRosters} teams</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {pick.busy && <Loading label="Loading league…" />}
            {preview && (
              <div className="stack-sm sleeper-preview">
                <p>
                  <strong>{preview.name}</strong> · {preview.season} · {preview.totalRosters} teams · roster{' '}
                  <code>{preview.rosterPositions.join(' ') || '—'}</code>
                </p>
                <details>
                  <summary>Scoring that will be used ({Object.keys(preview.scoring).length} rules)</summary>
                  <ScoringTable scoring={preview.scoring} />
                </details>
                {members.length > 0 && (
                  <>
                    <label className="toggle">
                      <input type="checkbox" checked={importMembers} onChange={(e) => setImportMembers(e.target.checked)} />
                      Add the {members.length} Sleeper managers as teams (they claim them with the invite link)
                    </label>
                    {importMembers && (
                      <>
                        <Field label="Which manager are you?">
                          <select value={mySleeperUserId} onChange={(e) => setMySleeperUserId(e.target.value)}>
                            {members.map((m) => (
                              <option key={m.userId} value={m.userId}>
                                {m.displayName}
                                {m.teamName ? ` — ${m.teamName}` : ''}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <label className="toggle">
                          <input type="checkbox" checked={importRosters} onChange={(e) => setImportRosters(e.target.checked)} />
                          Copy each manager’s Sleeper roster instead of drafting here
                          {me ? <span className="muted"> ({me.rosterPlayerIds.length} players on yours)</span> : null}
                        </label>
                        {tooManyMembers && (
                          <p className="warn">Only the first {meta.data.maxTeams} managers fit — Mona Lisa leagues max out at {meta.data.maxTeams}.</p>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card title="League">
        <div className="form-grid">
          <Field label="League name">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
          </Field>
          <Field label="NFL season" hint="The year the season kicks off.">
            <input type="number" value={season ?? ''} onChange={(e) => setSeason(Number(e.target.value))} />
          </Field>
          <Field label="Start week" hint="The league runs from here through the Super Bowl.">
            <select value={startWeek ?? ''} onChange={(e) => setStartWeek(Number(e.target.value))}>
              {meta.data.startWeeks.map((w) => (
                <option key={w.week} value={w.week}>
                  {w.label}
                  {w.week === meta.data!.defaultStartWeek ? ' — default' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Managers" hint={`Up to ${meta.data.maxTeams}.`}>
            <select value={maxTeams} onChange={(e) => setMaxTeams(Number(e.target.value))}>
              {Array.from({ length: meta.data.maxTeams - meta.data.minTeams + 1 }, (_, i) => meta.data!.minTeams + i).map((n) => (
                <option key={n} value={n}>
                  {n} managers
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Bench spots"
            hint={`${starters} starters + ${benchSlots} bench = ${starters + benchSlots} players per team.`}
          >
            <div className="row">
              <select value={benchMode} onChange={(e) => setBenchMode(e.target.value as 'auto' | 'custom')}>
                <option value="auto">Automatic for league size ({autoBench})</option>
                <option value="custom">Custom</option>
              </select>
              {benchMode === 'custom' && (
                <input
                  type="number"
                  className="w-sm"
                  min={0}
                  max={meta.data.maxBenchSlots}
                  value={benchCustom}
                  onChange={(e) => setBenchCustom(Number(e.target.value))}
                />
              )}
            </div>
          </Field>
          <Field label="Scoring">
            {preview ? (
              <input value={`From Sleeper: ${preview.name}`} disabled />
            ) : (
              <select value={preset ?? ''} onChange={(e) => setPreset(e.target.value)}>
                {meta.data.scoringPresets.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={allowFreeAgency} onChange={(e) => setAllowFreeAgency(e.target.checked)} />
          Allow free-agent pickups after the draft
        </label>
        <div className="slot-preview">
          {meta.data.starterSlots.map((s, i) => (
            <span key={i} className="slot-pill">
              {s.label}
            </span>
          ))}
          {Array.from({ length: benchSlots }, (_, i) => (
            <span key={`bn${i}`} className="slot-pill slot-bench">
              Bench
            </span>
          ))}
        </div>
      </Card>

      <Card title="Your team">
        <div className="form-grid">
          <Field label="Team name">
            <input value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} required />
          </Field>
          <Field label="Your name">
            <input value={managerName} onChange={(e) => setManagerName(e.target.value)} maxLength={60} required />
          </Field>
        </div>
        <p className="small muted">
          {account ? (
            <>
              It’ll be in your account, <strong>{account.username}</strong>.
            </>
          ) : (
            'Sign in or create your account above first.'
          )}
        </p>
      </Card>

      <ErrorNote error={submit.error} />
      <div className="row end">
        <button className="btn btn-gold" type="submit" disabled={!canSubmit || submit.busy}>
          {submit.busy ? 'Creating…' : 'Create league'}
        </button>
      </div>
    </form>
    </div>
  );
}
