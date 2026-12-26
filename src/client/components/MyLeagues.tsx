import { useState } from 'react';
import { inviteCodeFrom } from '../../shared/invite';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, LogIn, Search, X } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { fmtDateTime, fmtPts1 } from '../format';
import { forgetLeague, savedSleeperName, saveSleeperName, type MyLeague } from '../leagues';
import { ErrorNote, Field, TeamAvatar } from './ui';
import { weekLabel } from '../../shared/weeks';
import type { LeagueGlance, TeamSummary } from '../../shared/types';

const ART = ['🖼️', '🎨', '🏛️', '🗿', '🌅', '🦚'];

/** A league link that opens the sign-in sheet, with the team picked if we know it. */
export function signInPath(leagueId: string, teamId?: number) {
  return `/l/${leagueId}?signin=${teamId ?? 1}`;
}

/** Your leagues: signed in shows your team; otherwise a Sign in button. */
export function LeagueList({
  leagues,
  currentId,
  onPick,
}: {
  leagues: MyLeague[];
  currentId?: string;
  onPick?: () => void;
}) {
  return (
    <div className="stack-sm">
      {leagues.map((l, i) => {
        const current = l.id === currentId;
        const sub = l.team
          ? `${l.team.name}${l.team.isCommissioner ? ' · commissioner' : ''}`
          : 'Not signed in';
        return (
          <div key={l.id} className={`league-tile ${current ? 'current' : ''}`}>
            <Link
              to={l.team || current ? `/l/${l.id}` : signInPath(l.id)}
              className="league-tile-main"
              onClick={onPick}
              aria-current={current ? 'page' : undefined}
            >
              {l.team ? (
                <TeamAvatar team={l.team} size={48} />
              ) : (
                <span className="art" aria-hidden="true">
                  {ART[i % ART.length]}
                </span>
              )}
              <span className="grow" style={{ minWidth: 0 }}>
                <strong className="block ellipsis" style={{ fontSize: 16 }}>
                  {l.name}
                </strong>
                <span className="small muted block ellipsis">
                  {sub}
                  {!l.team && l.season && l.startWeek ? ` · ${l.season} · from ${weekLabel(l.startWeek)}` : ''}
                </span>
                {l.team && <GlanceLine leagueId={l.id} />}
              </span>
              {current ? (
                <span className="tile-tag">
                  <Check size={14} /> Here
                </span>
              ) : l.team ? (
                <ArrowRight size={18} className="muted" />
              ) : (
                <span className="tile-tag gold">
                  <LogIn size={14} /> Sign in
                </span>
              )}
            </Link>
            {!l.team && !current && (
              <button
                type="button"
                className="icon-btn sm tile-forget"
                aria-label={`Remove ${l.name} from this list`}
                onClick={() => forgetLeague(l.id)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ordinal(n: number): string {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** Your place, season total and this week's points, under the league name. */
function GlanceLine({ leagueId }: { leagueId: string }) {
  const g = useApi<LeagueGlance>(`/leagues/${leagueId}/glance`, 60_000).data;
  if (!g) return <span className="glance glance-loading" aria-hidden="true" />;
  if (g.draftStatus === 'drafting') return <span className="glance"><span className="glance-pill live"><i className="glance-dot" /> Draft is live</span></span>;
  if (g.draftStatus === 'pre') return <span className="glance"><span className="glance-pill">{g.draftAt ? `Draft ${fmtDateTime(g.draftAt)}` : 'Draft not scheduled yet'}</span></span>;
  return (
    <span className="glance">
      <span className={`glance-pill ${g.rank === 1 ? 'gold' : ''}`}>
        {g.rank != null ? <>{g.rank === 1 ? '🏆 ' : ''}<b>{ordinal(g.rank)}</b> of {g.teams}</> : 'Season not started'}
      </span>
      {g.total != null && g.rank != null && (
        <span className="glance-pill">
          <b>{fmtPts1(g.total)}</b> pts{g.behind ? <span className="faint"> · −{fmtPts1(g.behind)}</span> : null}
        </span>
      )}
      {g.week && (
        <span className={`glance-pill ${g.week.live ? 'live' : ''}`}>
          {g.week.live && <i className="glance-dot" />}
          {g.week.label.replace(/^Week /, 'Wk ')} <b>{fmtPts1(g.week.points)}</b>
        </span>
      )}
    </span>
  );
}

interface Found {
  sleeperName: string;
  leagues: { id: string; name: string; season: number; startWeek: number; team: TeamSummary }[];
}

/** Sign in from any device: find your leagues by Sleeper username, or use an invite code. */
export function FindLeagues({ onPick }: { onPick?: () => void }) {
  const [username, setUsername] = useState(savedSleeperName);
  const [found, setFound] = useState<Found | null>(null);
  const [code, setCode] = useState('');
  const action = useAction();
  const navigate = useNavigate();

  const go = (path: string) => {
    onPick?.();
    navigate(path);
  };

  return (
    <div className="stack">
      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const name = username.trim();
          if (!name) return;
          void action.run(async () => {
            setFound(null);
            const res = await api<Found>(`/leagues/find?username=${encodeURIComponent(name)}`);
            saveSleeperName(name);
            setFound(res);
          });
        }}
      >
        <Field label="Your Sleeper username" hint="Finds Mona Lisa leagues imported from Sleeper.">
          <div className="row">
            <input
              className="grow"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="username"
              aria-label="Sleeper username"
            />
            <button className="btn btn-gold" disabled={action.busy || !username.trim()}>
              <Search size={16} /> {action.busy ? 'Finding…' : 'Find'}
            </button>
          </div>
        </Field>
        <ErrorNote error={action.error} />
      </form>

      {found && (
        <div className="stack-sm" aria-live="polite">
          {found.leagues.length === 0 ? (
            <p className="small muted">
              No Mona Lisa leagues have a team for {found.sleeperName} yet. Ask your commissioner for the invite code.
            </p>
          ) : (
            found.leagues.map((l) => (
              <div key={`${l.id}:${l.team.id}`} className="league-tile">
                <div className="league-tile-main">
                  <TeamAvatar team={l.team} size={44} />
                  <span className="grow" style={{ minWidth: 0 }}>
                    <strong className="block ellipsis">{l.name}</strong>
                    <span className="small muted block ellipsis">
                      {l.team.name}
                      {l.team.isCommissioner ? ' · commissioner' : ''} · {l.season} · from {weekLabel(l.startWeek)}
                    </span>
                  </span>
                  {l.team.hasAccount ? (
                    <span className="small muted" style={{ maxWidth: 110, textAlign: 'right' }}>
                      Signs in with an account
                    </span>
                  ) : l.team.claimed ? (
                    <button type="button" className="btn btn-small btn-gold" onClick={() => go(signInPath(l.id, l.team.id))}>
                      Sign in
                    </button>
                  ) : (
                    <span className="small muted" style={{ maxWidth: 110, textAlign: 'right' }}>
                      Not claimed yet: use the invite code
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) go(`/join/${code.trim().toUpperCase()}`);
        }}
      >
        <div className="divider-label small muted">or use an invite code</div>
        <div className="row">
          <input
            aria-label="Invite code"
            placeholder="Code or invite link"
            value={code}
            autoCapitalize="characters"
            autoCorrect="off"
            onChange={(e) => setCode(inviteCodeFrom(e.target.value))}
            className="code-input grow"
          />
          <button className="btn btn-ghost" type="submit" disabled={!code.trim()}>
            Go <ArrowRight size={16} />
          </button>
        </div>
        <p className="small muted">Join a league as a new manager, or sign in to your team in it.</p>
      </form>
    </div>
  );
}
