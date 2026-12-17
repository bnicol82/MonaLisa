import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../hooks';
import { Card } from '../components/ui';
import { weekLabel } from '../../shared/weeks';

interface MyLeagues {
  leagues: { id: string; name: string; season: number; startWeek: number; teamName: string | null }[];
}

export function HomePage() {
  const mine = useApi<MyLeagues>('/leagues/mine');
  const [code, setCode] = useState('');
  const navigate = useNavigate();

  return (
    <div className="stack">
      <section className="hero">
        <h1>Fantasy football for the stretch run.</h1>
        <p>
          Mona Lisa picks up where season-long leagues leave off: draft a small roster, start four players a week, and
          ride them from the last weeks of the regular season through the Super Bowl. Up to eight managers, scored live
          with Sleeper stats.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-gold" to="/create">
            Start a league
          </Link>
          <Link className="btn btn-ghost" to="/create?sleeper=1">
            Import from Sleeper
          </Link>
        </div>
      </section>

      <div className="grid-2">
        <Card title="Your leagues">
          {mine.data && mine.data.leagues.length > 0 ? (
            <ul className="list">
              {mine.data.leagues.map((l) => (
                <li key={l.id}>
                  <Link to={`/l/${l.id}`} className="list-link">
                    <strong>{l.name}</strong>
                    <span className="muted">
                      {l.teamName ? `${l.teamName} · ` : ''}
                      {l.season} season · starts {weekLabel(l.startWeek)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Leagues you create or join on this device show up here.</p>
          )}
        </Card>

        <Card title="Join a league">
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) navigate(`/join/${code.trim().toUpperCase()}`);
            }}
          >
            <input
              aria-label="Invite code"
              placeholder="Invite code"
              value={code}
              maxLength={6}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="code-input"
            />
            <button className="btn" type="submit" disabled={!code.trim()}>
              Join
            </button>
          </form>
          <p className="muted small">Your commissioner can share the code or an invite link from the league page.</p>
        </Card>
      </div>
    </div>
  );
}
