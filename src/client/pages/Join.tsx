import { useState, type ReactNode } from 'react';
import { inviteCodeFrom } from '../../shared/invite';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useAccount } from '../account';
import { AccountGate } from '../components/AccountForms';
import { Card, ErrorNote, Field, Loading, TeamAvatar } from '../components/ui';
import type { TeamSummary } from '../../shared/types';
import { weekLabel } from '../../shared/weeks';

interface JoinInfo {
  league: { id: string; name: string; season: number; startWeek: number; maxTeams: number; draftStatus: string };
  teams: TeamSummary[];
  openSpots: number;
}

/** new: a new team · claim: an unclaimed team (imported from Sleeper or released) · link: an older team with a team PIN. */
type Mode = { kind: 'new' } | { kind: 'claim'; team: TeamSummary } | { kind: 'link'; team: TeamSummary };

export function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const info = useApi<JoinInfo>(code ? `/join/${encodeURIComponent(code)}` : null);
  const { account, view, loading: accountLoading, reload: reloadAccount } = useAccount();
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
          <input
            aria-label="Invite code"
            placeholder="Code or invite link"
            value={typed}
            autoCapitalize="characters"
            autoCorrect="off"
            onChange={(e) => setTyped(inviteCodeFrom(e.target.value))}
            className="code-input"
          />
          <button className="btn">Continue</button>
        </form>
      </Card>
    );
  }

  if (info.error) return <ErrorNote error={info.error} />;
  if (!info.data || accountLoading) return <Loading />;
  const { league, teams, openSpots } = info.data;
  const mine = view?.teams.find((t) => t.leagueId === league.id);

  const submit = () =>
    action.run(async () => {
      if (!mode) return;
      if (mode.kind === 'link') {
        await api(`/leagues/${league.id}/login`, { body: { teamId: mode.team.id, pin } });
      } else {
        await api(`/join/${encodeURIComponent(code)}`, {
          body: {
            claimTeamId: mode.kind === 'claim' ? mode.team.id : null,
            teamName: teamName || undefined,
            managerName: managerName || undefined,
          },
        });
      }
      await reloadAccount();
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
      setManagerName(account?.username ?? '');
    }
  };

  const header = (
    <div>
      <h1>{league.name}</h1>
      <p className="muted">
        {league.season} season · {weekLabel(league.startWeek)} through the Super Bowl · {teams.length}/{league.maxTeams} teams
      </p>
    </div>
  );

  const teamRow = (t: TeamSummary, aside: ReactNode) => (
    <li key={t.id} className="list-row">
      <TeamAvatar team={t} />
      <div className="grow" style={{ minWidth: 0 }}>
        <strong className="block ellipsis">{t.name}</strong>
        <div className="muted small ellipsis">
          {t.managerName}
          {t.isCommissioner ? ' · commissioner' : ''}
        </div>
      </div>
      {aside}
    </li>
  );

  if (!account) {
    return (
      <div className="stack narrow">
        {header}
        <Card title="Sign in to join">
          <p className="small muted">Make a Mona Lisa account (or sign in to yours), then pick your team. One username and PIN for every league.</p>
          <AccountGate initial="signup" onDone={() => void info.reload()} />
        </Card>
        <Card title="Who’s in">
          <ul className="list">{teams.map((t) => teamRow(t, t.claimed ? null : <span className="small muted">Open</span>))}</ul>
        </Card>
      </div>
    );
  }

  if (mine) {
    return (
      <div className="stack narrow">
        {header}
        <Card>
          <div className="row">
            <TeamAvatar team={mine.team} size={44} />
            <div className="grow">
              <div className="small muted">You’re in this league as</div>
              <strong>{mine.team.name}</strong>
            </div>
          </div>
          <Link className="btn btn-gold btn-block" to={`/l/${league.id}`}>
            Open the league <ArrowRight size={18} />
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack narrow">
      {header}
      <p className="small muted">
        Joining as <strong>{account.username}</strong>.
      </p>

      <Card title="Pick your team">
        <ul className="list">
          {teams.map((t) =>
            teamRow(
              t,
              t.hasAccount ? (
                <span className="small muted">Taken</span>
              ) : t.claimed ? (
                <button className="btn btn-small btn-ghost" onClick={() => pickMode({ kind: 'link', team: t })}>
                  It’s mine
                </button>
              ) : (
                <button className="btn btn-small" onClick={() => pickMode({ kind: 'claim', team: t })}>
                  This is me
                </button>
              ),
            ),
          )}
        </ul>
        {openSpots > 0 && (
          <button className="btn btn-gold" onClick={() => pickMode({ kind: 'new' })}>
            Create a new team ({openSpots} spot{openSpots === 1 ? '' : 's'} left)
          </button>
        )}
      </Card>

      {mode && (
        <Card title={mode.kind === 'link' ? `Add ${mode.team.name}` : mode.kind === 'claim' ? `Claim ${mode.team.name}` : 'New team'}>
          <form
            className="stack-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {mode.kind === 'link' ? (
              <>
                <p className="small muted">
                  Enter this team’s PIN one last time. The team moves into your account, and after that you just sign in as{' '}
                  {account.username}.
                </p>
                <Field label="Team PIN">
                  <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="off" autoFocus required />
                </Field>
              </>
            ) : (
              <div className="form-grid">
                <Field label="Team name">
                  <input value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} required />
                </Field>
                <Field label="Your name">
                  <input value={managerName} onChange={(e) => setManagerName(e.target.value)} maxLength={60} required />
                </Field>
              </div>
            )}
            <ErrorNote error={action.error} />
            <div className="row end">
              <button
                className="btn btn-gold"
                disabled={action.busy || (mode.kind === 'link' ? pin.length < 4 : !teamName.trim() || !managerName.trim())}
              >
                {action.busy ? 'Working…' : mode.kind === 'link' ? 'Add to my account' : mode.kind === 'claim' ? 'Claim team' : 'Join league'}
              </button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
