import { useState } from 'react';
import { inviteCodeFrom } from '../../shared/invite';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, LogIn, Sparkles, UserRound } from 'lucide-react';
import { Card } from '../components/ui';
import { InstallCard } from '../components/InstallApp';
import { Logo } from '../components/Logo';
import { Sheet } from '../components/Sheet';
import { LeagueList } from '../components/MyLeagues';
import { AccountGate, DeviceTeamsCard } from '../components/AccountForms';
import { ModeButton } from '../components/ModeToggle';
import { useMyLeagues } from '../leagues';
import { useAccount } from '../account';

export function HomePage() {
  const { leagues } = useMyLeagues();
  const { account, loading } = useAccount();
  const [signIn, setSignIn] = useState(false);
  const slot = document.getElementById('topbar-slot');
  const returning = leagues.length > 0 || account != null;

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
            {account ? (
              <Link className="btn btn-small btn-ghost account-chip" to="/account" aria-label={`Account: ${account.username}`}>
                <UserRound size={16} /> <span className="ellipsis">{account.username}</span>
              </Link>
            ) : (
              !loading && (
                <button className="btn btn-small btn-ghost" onClick={() => setSignIn(true)}>
                  <LogIn size={16} /> Sign in
                </button>
              )
            )}
          </>,
          slot,
        )}
      <InstallCard />

      {account ? (
        <>
          <Card
            title="Your leagues"
            actions={
              <Link className="btn-link small" to="/account">
                Account
              </Link>
            }
          >
            {leagues.length > 0 ? (
              <LeagueList leagues={leagues} />
            ) : (
              <p className="small muted">No leagues yet. Join one with an invite code, or start your own below.</p>
            )}
          </Card>
          <DeviceTeamsCard />
          <InviteCodeCard />
          {hero}
        </>
      ) : loading ? (
        // First visit on this device: wait for the server rather than flash the sign-in form.
        <div className="stack" aria-busy="true" aria-label="Loading your account">
          <div className="skeleton" style={{ height: 140 }} />
          <div className="skeleton" style={{ height: 96 }} />
        </div>
      ) : leagues.length > 0 ? (
        <>
          <Card title="One sign-in for every league">
            <p className="small muted">
              Make a Mona Lisa account: a username and PIN that open all your teams on any device. No more invite codes or team PINs.
            </p>
            <AccountGate initial="signup" />
          </Card>
          <Card title="Your leagues on this device">
            <LeagueList leagues={leagues} />
          </Card>
          {hero}
        </>
      ) : (
        <>
          {hero}
          <Card title="Sign in">
            <AccountGate />
          </Card>
          <InviteCodeCard />
        </>
      )}

      <Sheet open={signIn} onClose={() => setSignIn(false)} title="Your Mona Lisa account">
        <AccountGate onDone={() => setSignIn(false)} />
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
        <div className="step">
          <span className="emoji">🔄</span>
          <div>
            <strong>One move a week</strong>
            <span className="small muted">Waivers allow one add/drop per week, worst record picks first.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Join a league from its invite code. */
function InviteCodeCard() {
  const [code, setCode] = useState('');
  const navigate = useNavigate();
  return (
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
          placeholder="Code or invite link"
          value={code}
          autoCapitalize="characters"
          autoCorrect="off"
          onChange={(e) => setCode(inviteCodeFrom(e.target.value))}
          className="code-input grow"
        />
        <button className="btn btn-ghost" type="submit" disabled={!code.trim()}>
          Join <ArrowRight size={16} />
        </button>
      </form>
    </Card>
  );
}
