import { useState } from 'react';
import { NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { ErrorNote, Loading } from '../components/ui';
import type { LeagueDetail } from '../../shared/types';
import { fmtDateTime } from '../format';

export interface LeagueContext {
  league: LeagueDetail;
  reload: () => Promise<void>;
}

export function useLeague(): LeagueContext {
  return useOutletContext<LeagueContext>();
}

export function LeagueLayout() {
  const { leagueId } = useParams();
  const { data: league, error, reload } = useApi<LeagueDetail>(`/leagues/${leagueId}`, 60_000);

  if (error) return <ErrorNote error={error} />;
  if (!league) return <Loading />;

  const current = league.weeks.find((w) => w.week === league.currentWeek);

  return (
    <div className="stack">
      <div className="league-head">
        <div>
          <h1>{league.name}</h1>
          <p className="muted">
            {league.season} season · {league.teams.length}/{league.maxTeams} teams ·{' '}
            {current ? (
              <>
                {current.label} lineups lock {fmtDateTime(current.lockAt)}
              </>
            ) : (
              'Season complete'
            )}
          </p>
        </div>
        <SessionBox league={league} reload={reload} />
      </div>

      <nav className="tabs" aria-label="League">
        <NavLink end to=".">
          Standings
        </NavLink>
        {league.myTeamId != null && <NavLink to={`team/${league.myTeamId}`}>My team</NavLink>}
        <NavLink to="draft">Draft</NavLink>
        <NavLink to="players">Players</NavLink>
        <NavLink to="activity">Activity</NavLink>
        <NavLink to="rules">Rules</NavLink>
        {league.isCommissioner && <NavLink to="settings">Settings</NavLink>}
      </nav>

      <Outlet context={{ league, reload } satisfies LeagueContext} />
    </div>
  );
}

function SessionBox({ league, reload }: LeagueContext) {
  const [open, setOpen] = useState(false);
  const [teamId, setTeamId] = useState<number | ''>('');
  const [pin, setPin] = useState('');
  const [copied, setCopied] = useState(false);
  const action = useAction();
  const me = league.teams.find((t) => t.id === league.myTeamId);

  if (me) {
    const link = league.inviteCode ? `${window.location.origin}/join/${league.inviteCode}` : null;
    return (
      <div className="session">
        <span className="muted small">
          Signed in as <strong>{me.name}</strong>
        </span>
        {link && (
          <button
            className="btn btn-small btn-ghost"
            onClick={() => {
              void navigator.clipboard?.writeText(link).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              });
            }}
            title={link}
          >
            {copied ? 'Link copied' : `Invite: ${league.inviteCode}`}
          </button>
        )}
        <button
          className="btn btn-small btn-link"
          onClick={() => void action.run(async () => {
            await api(`/leagues/${league.id}/logout`, { body: {} });
            await reload();
          })}
        >
          Sign out
        </button>
      </div>
    );
  }

  const claimed = league.teams.filter((t) => t.claimed);
  return (
    <div className="session">
      {!open ? (
        <button className="btn btn-small" onClick={() => setOpen(true)}>
          Sign in to your team
        </button>
      ) : (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            if (teamId === '') return;
            void action.run(async () => {
              await api(`/leagues/${league.id}/login`, { body: { teamId, pin } });
              setPin('');
              await reload();
            });
          }}
        >
          <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Your team…</option>
            {claimed.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <input aria-label="PIN" type="password" placeholder="PIN" className="w-sm" value={pin} onChange={(e) => setPin(e.target.value)} />
          <button className="btn btn-small" disabled={action.busy || teamId === '' || pin.length < 4}>
            Sign in
          </button>
        </form>
      )}
      <ErrorNote error={action.error} />
    </div>
  );
}
