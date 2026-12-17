import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowRight, LogIn, Sparkles } from 'lucide-react';
import { Card } from '../components/ui';
import { Logo } from '../components/Logo';
import { Sheet } from '../components/Sheet';
import { FindLeagues, LeagueList } from '../components/MyLeagues';
import { ModeButton } from '../components/ModeToggle';
import { useMyLeagues } from '../leagues';

export function HomePage() {
  const { leagues } = useMyLeagues();
  const [signIn, setSignIn] = useState(false);
  const slot = document.getElementById('topbar-slot');
  const returning = leagues.length > 0;

  const hero = (
    <section className={`hero ${returning ? 'hero-compact' : ''}`}>
      <Logo size={150} className="hero-art" />
      <span className="eyebrow">
        <Sparkles size={14} /> Playoff fantasy football
      </span>
      <h1>
        Your season isn’t over.
        <br />
        <span className="grad-text">It’s a masterpiece.</span>
      </h1>
      {!returning && (
        <p>
          Draft a small roster, start four players a week, and ride them from the final weeks of the regular season all the way
          through the Super Bowl. Up to eight managers, scored live with Sleeper stats.
        </p>
      )}
      <div className="hero-actions">
        <Link className={`btn btn-gold ${returning ? '' : 'btn-lg'}`} to="/create?sleeper=1">
          {returning ? 'New league from Sleeper' : 'Import from Sleeper'} <ArrowRight size={18} />
        </Link>
        <Link className={`btn btn-ghost ${returning ? '' : 'btn-lg'}`} to="/create">
          Start from scratch
        </Link>
      </div>
    </section>
  );

  return (
    <div className="stack">
      {slot &&
        createPortal(
          <>
            <ModeButton />
            <button className="btn btn-small btn-ghost" onClick={() => setSignIn(true)}>
              <LogIn size={16} /> Sign in
            </button>
          </>,
          slot,
        )}

      {returning ? (
        <>
          <Card
            title="Your leagues"
            actions={
              <button className="btn-link small" onClick={() => setSignIn(true)}>
                Find another
              </button>
            }
          >
            <LeagueList leagues={leagues} />
          </Card>
          {hero}
        </>
      ) : (
        <>
          {hero}
          <Card title="Already in a league?">
            <FindLeagues />
          </Card>
        </>
      )}

      <Sheet open={signIn} onClose={() => setSignIn(false)} title="Sign in to a league">
        <FindLeagues onPick={() => setSignIn(false)} />
      </Sheet>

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
