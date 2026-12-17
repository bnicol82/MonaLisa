import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useApi } from '../hooks';
import { Card } from '../components/ui';
import { Logo } from '../components/Logo';
import { weekLabel } from '../../shared/weeks';

interface MyLeagues {
  leagues: { id: string; name: string; season: number; startWeek: number; teamName: string | null }[];
}

const ART = ['🖼️', '🎨', '🏛️', '🗿', '🌅', '🦚'];

export function HomePage() {
  const mine = useApi<MyLeagues>('/leagues/mine');
  const [code, setCode] = useState('');
  const navigate = useNavigate();
  const leagues = mine.data?.leagues ?? [];

  return (
    <div className="stack">
      <section className="hero">
        <Logo size={150} className="hero-art" />
        <span className="eyebrow">
          <Sparkles size={14} /> Playoff fantasy football
        </span>
        <h1>
          Your season isn’t over.
          <br />
          <span className="grad-text">It’s a masterpiece.</span>
        </h1>
        <p>
          Draft a tiny roster, start four players a week, and ride them from the final weeks of the regular season all the way
          through the Super Bowl. Up to eight managers, scored live with Sleeper stats.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-gold btn-lg" to="/create?sleeper=1">
            Import from Sleeper <ArrowRight size={18} />
          </Link>
          <Link className="btn btn-lg btn-ghost" to="/create">
            Start from scratch
          </Link>
        </div>
      </section>

      {leagues.length > 0 && (
        <Card title="Your leagues">
          <div className="stack-sm">
            {leagues.map((l, i) => (
              <Link key={l.id} to={`/l/${l.id}`} className="league-tile">
                <span className="art" aria-hidden="true">
                  {ART[i % ART.length]}
                </span>
                <span className="grow">
                  <strong className="block ellipsis" style={{ fontSize: 16 }}>
                    {l.name}
                  </strong>
                  <span className="small muted">
                    {l.teamName ? `${l.teamName} · ` : ''}
                    {l.season} · starts {weekLabel(l.startWeek)}
                  </span>
                </span>
                <ArrowRight size={18} className="muted" />
              </Link>
            ))}
          </div>
        </Card>
      )}

      <Card title="Got an invite code?">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) navigate(`/join/${code.trim().toUpperCase()}`);
          }}
        >
          <input
            aria-label="Invite code"
            placeholder="ABC123"
            value={code}
            maxLength={6}
            autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="code-input grow"
          />
          <button className="btn btn-gold btn-lg" type="submit" disabled={!code.trim()}>
            Join
          </button>
        </form>
      </Card>

      <div className="steps">
        <div className="step">
          <span className="emoji">🎯</span>
          <div>
            <strong>Draft small</strong>
            <span className="small muted">A snake draft for six-ish players. Bench grows when the league is smaller.</span>
          </div>
        </div>
        <div className="step">
          <span className="emoji">🔒</span>
          <div>
            <strong>Start four</strong>
            <span className="small muted">One QB/RB/WR/TE plus three flex spots that take kickers and defenses too.</span>
          </div>
        </div>
        <div className="step">
          <span className="emoji">🏆</span>
          <div>
            <strong>Ride it out</strong>
            <span className="small muted">Most total points through the Super Bowl takes the gallery.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
