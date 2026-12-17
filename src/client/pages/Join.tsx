import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { Card, ErrorNote, Field, Loading, TeamAvatar } from '../components/ui';
import type { TeamSummary } from '../../shared/types';
import { weekLabel } from '../../shared/weeks';

interface JoinInfo {
  league: { id: string; name: string; season: number; startWeek: number; maxTeams: number; draftStatus: string };
  teams: TeamSummary[];
  openSpots: number;
}

type Mode = { kind: 'new' } | { kind: 'claim'; team: TeamSummary } | { kind: 'login'; team: TeamSummary };

export function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const info = useApi<JoinInfo>(code ? `/join/${encodeURIComponent(code)}` : null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [teamName, setTeamName] = useState('');
  const [managerName, setManagerName] = useState('');
  const [pin, setPin] = useState('');
  const action = useAction();

  if (!code) {
    return (
      <Card title="Join a league" className="narrow">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) navigate(`/join/${typed.trim().toUpperCase()}`);
          }}
        >
          <input placeholder="Invite code" value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} className="code-input" />
          <button className="btn">Continue</button>
        </form>
      </Card>
    );
  }

  if (info.error) return <ErrorNote error={info.error} />;
  if (!info.data) return <Loading />;
  const { league, teams, openSpots } = info.data;

  const submit = () =>
    action.run(async () => {
      if (!mode) return;
      if (mode.kind === 'login') {
        await api(`/leagues/${league.id}/login`, { body: { teamId: mode.team.id, pin } });
      } else {
        await api(`/join/${encodeURIComponent(code)}`, {
          body: {
            claimTeamId: mode.kind === 'claim' ? mode.team.id : null,
            teamName: teamName || undefined,
            managerName: managerName || undefined,
            pin,
          },
        });
      }
      navigate(`/l/${league.id}`);
    });

  const pickMode = (m: Mode) => {
    setMode(m);
    setPin('');
    action.setError(null);
    if (m.kind === 'claim') {
      setTeamName(m.team.name);
      setManagerName(m.team.managerName);
    } else if (m.kind === 'new') {
      setTeamName('');
      setManagerName('');
    }
  };

  return (
    <div className="stack narrow">
      <div>
        <h1>{league.name}</h1>
        <p className="muted">
          {league.season} season · {weekLabel(league.startWeek)} through the Super Bowl · {teams.length}/{league.maxTeams} teams
        </p>
      </div>

      <Card title="Pick your team">
        <ul className="list">
          {teams.map((t) => (
            <li key={t.id} className="list-row">
              <TeamAvatar team={t} />
              <div className="grow">
                <strong>{t.name}</strong>
                <div className="muted small">
                  {t.managerName}
                  {t.isCommissioner ? ' · commissioner' : ''}
                </div>
              </div>
              {t.claimed ? (
                <button className="btn btn-small btn-ghost" onClick={() => pickMode({ kind: 'login', team: t })}>
                  Sign in
                </button>
              ) : (
                <button className="btn btn-small" onClick={() => pickMode({ kind: 'claim', team: t })}>
                  This is me
                </button>
              )}
            </li>
          ))}
        </ul>
        {openSpots > 0 && (
          <button className="btn btn-gold" onClick={() => pickMode({ kind: 'new' })}>
            Create a new team ({openSpots} spot{openSpots === 1 ? '' : 's'} left)
          </button>
        )}
      </Card>

      {mode && (
        <Card
          title={mode.kind === 'login' ? `Sign in as ${mode.team.name}` : mode.kind === 'claim' ? `Claim ${mode.team.name}` : 'New team'}
        >
          <form
            className="stack-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {mode.kind !== 'login' && (
              <div className="form-grid">
                <Field label="Team name">
                  <input value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} required />
                </Field>
                <Field label="Your name">
                  <input value={managerName} onChange={(e) => setManagerName(e.target.value)} maxLength={60} required />
                </Field>
              </div>
            )}
            <Field label={mode.kind === 'login' ? 'PIN' : 'Choose a PIN'} hint={mode.kind === 'login' ? undefined : 'At least 4 characters.'}>
              <input
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                autoComplete={mode.kind === 'login' ? 'current-password' : 'new-password'}
                autoFocus
                required
              />
            </Field>
            <ErrorNote error={action.error} />
            <div className="row end">
              <button className="btn btn-gold" disabled={action.busy || pin.length < 4}>
                {action.busy ? 'Working…' : mode.kind === 'login' ? 'Sign in' : 'Join league'}
              </button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
