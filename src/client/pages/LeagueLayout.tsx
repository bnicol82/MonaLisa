import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useTabSwipe } from '../swipe';
import { ArrowLeftRight, BookOpen, Bot, Route, ChevronDown, Clock3, LogOut, Medal, MessageCircle, Palette, Printer, Settings, Share2, Shirt, Trophy, UserRound, UserSearch, ListOrdered, Menu, Radio, Smartphone } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { ErrorNote, Field, Loading, TeamAvatar } from '../components/ui';
import { Sheet } from '../components/Sheet';
import { useInstallAction } from '../components/InstallApp';
import { useToast } from '../components/Toast';
import type { LeagueDetail, NflStandings } from '../../shared/types';
import { NflContext } from '../nfl';
import { fmtCountdown, fmtDateTime } from '../format';
import { useUnreadChat, useUnreadDms } from '../chat-state';
import { myWaiverTurn } from '../waivers';
import { rememberLeague, useMyLeagues } from '../leagues';
import { LeagueList } from '../components/MyLeagues';
import { ModeRow, SoundRows } from '../components/ModeToggle';
import { sounds } from '../sound';
import { AccountGate } from '../components/AccountForms';
import { setAccountView, signOutAccount, useAccount } from '../account';
import type { AccountView } from '../../shared/types';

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
  // The NFL playoff picture: badges on players everywhere, and the Playoffs tab.
  const nfl = useApi<NflStandings>(`/leagues/${leagueId}/nfl`, 2 * 60_000);
  const [menuOpen, setMenuOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [presetTeam, setPresetTeam] = useState<number | null>(null);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const unread = useUnreadChat(leagueId!, league?.myTeamId ?? null) + useUnreadDms(leagueId!, league?.myTeamId ?? null);

  useEffect(() => {
    setMenuOpen(false);
    setSwitchOpen(false);
  }, [location.pathname]);

  // Remember this league on this device, so it stays in "Your leagues" even after signing out.
  useEffect(() => {
    if (league) rememberLeague(league.id, league.name);
  }, [league?.id, league?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  // ?signin=<teamId> (from the home page) opens the sign-in sheet with that team picked.
  const signinParam = params.get('signin');
  useEffect(() => {
    if (!league || signinParam == null) return;
    const next = new URLSearchParams(params);
    next.delete('signin');
    setParams(next, { replace: true });
    if (league.myTeamId != null) return;
    const id = Number(signinParam);
    setPresetTeam(league.teams.some((t) => t.id === id && t.claimed) ? id : null);
    setMenuOpen(true);
  }, [league, signinParam]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorNote error={error} />;
  if (!league) return <Loading />;
  return <LeagueShell league={league} {...{ reload, nfl, menuOpen, setMenuOpen, switchOpen, setSwitchOpen, presetTeam, unread }} />;
}

function LeagueShell({
  league,
  reload,
  nfl,
  menuOpen,
  setMenuOpen,
  switchOpen,
  setSwitchOpen,
  presetTeam,
  unread,
}: {
  league: LeagueDetail;
  reload: () => Promise<void>;
  nfl: ReturnType<typeof useApi<NflStandings>>;
  menuOpen: boolean;
  setMenuOpen: (v: boolean) => void;
  switchOpen: boolean;
  setSwitchOpen: (v: boolean) => void;
  presetTeam: number | null;
  unread: number;
}) {
  // Your waiver turn just started: call it out.
  const myTurn = myWaiverTurn(league);
  const hadTurn = useRef<boolean | null>(null);
  useEffect(() => {
    if (hadTurn.current === false && myTurn) sounds.onClock();
    hadTurn.current = myTurn;
  }, [myTurn]);

  const me = league.teams.find((t) => t.id === league.myTeamId);
  const slot = document.getElementById('topbar-slot');

  // Swipe left / right to move along the tab bar.
  const location = useLocation();
  const navigate = useNavigate();
  const tabs = ['', ...(me ? [`team/${me.id}`] : []), league.draftStatus === 'complete' ? 'live' : 'draft', 'players', 'playoffs', 'chat'];
  const base = `/l/${league.id}`;
  const rest = location.pathname.startsWith(base) ? location.pathname.slice(base.length).replace(/^\/|\/$/g, '') : null;
  const tabIndex = rest == null ? -1 : tabs.indexOf(rest);
  useTabSwipe((dir) => {
    const next = tabIndex + (dir === 'next' ? 1 : -1);
    if (next < 0 || next >= tabs.length) return;
    navigate(`${base}/${tabs[next]}`, { state: { swipe: dir } });
  }, tabIndex >= 0);
  const swipe = (location.state as { swipe?: 'next' | 'prev' } | null)?.swipe;

  return (
    <NflContext.Provider value={{ data: nfl.data, error: nfl.error, reload: nfl.reload }}>
    <div className="stack">
      {slot &&
        createPortal(
          <button
            className="icon-btn menu-btn"
            onClick={() => setMenuOpen(true)}
            aria-label={`${me ? `Account: ${me.name}` : 'League menu'}${league.tradesWaiting ? ` (${league.tradesWaiting} trade${league.tradesWaiting === 1 ? '' : 's'} waiting)` : ''}`}
          >
            {me ? <TeamAvatar team={me} size={34} /> : <Menu size={18} />}
            {league.tradesWaiting > 0 && <span className="menu-badge">{league.tradesWaiting}</span>}
          </button>,
          slot,
        )}

      <LeagueHeader league={league} onSignIn={() => setMenuOpen(true)} onSwitch={() => setSwitchOpen(true)} />
      <nav className="bottom-nav" aria-label="League">
        <NavLink end to="." className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Trophy size={22} />
          <span>League</span>
        </NavLink>
        {me && (
          <NavLink to={`team/${me.id}`} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <Shirt size={22} />
            <span>My team</span>
          </NavLink>
        )}
        {league.draftStatus === 'complete' ? (
          <NavLink to="live" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <Radio size={22} />
            <span>Live</span>
            {league.weeks.some((w) => w.locked && !w.closed) && (
              <>
                <span className="nav-badge live" aria-hidden="true" />
                <span className="sr-only"> (games under way)</span>
              </>
            )}
          </NavLink>
        ) : (
          <NavLink to="draft" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <ListOrdered size={22} />
            <span>Draft</span>
            {league.draftStatus === 'drafting' && (
              <>
                <span className="nav-badge" aria-hidden="true">
                  !
                </span>
                <span className="sr-only"> (live)</span>
              </>
            )}
          </NavLink>
        )}
        <NavLink to="players" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <UserSearch size={22} />
          <span>Players</span>
          {myWaiverTurn(league) && (
            <>
              <span className="nav-badge" aria-hidden="true">
                !
              </span>
              <span className="sr-only"> (your waiver turn)</span>
            </>
          )}
        </NavLink>
        <NavLink to="playoffs" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Medal size={22} />
          <span>Playoffs</span>
        </NavLink>
        <NavLink to="chat" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <MessageCircle size={22} />
          <span>Chat</span>
          {unread > 0 && (
            <>
              <span className="nav-badge" aria-hidden="true">
                {unread > 9 ? '9+' : unread}
              </span>
              <span className="sr-only"> ({unread} new)</span>
            </>
          )}
        </NavLink>
      </nav>
      <div key={location.pathname} className={`tab-pane ${swipe ? `swipe-${swipe}` : ''}`}>
        <Outlet context={{ league, reload } satisfies LeagueContext} />
      </div>


      <LeagueMenu
        league={league}
        reload={reload}
        open={menuOpen}
        presetTeamId={presetTeam}
        onClose={() => setMenuOpen(false)}
        onSwitch={() => {
          setMenuOpen(false);
          setSwitchOpen(true);
        }}
      />
      <LeagueSwitcher currentId={league.id} open={switchOpen} onClose={() => setSwitchOpen(false)} />
    </div>
    </NflContext.Provider>
  );
}

/** Your leagues, from the league name in the header or the account menu. */
function LeagueSwitcher({ currentId, open, onClose }: { currentId: string; open: boolean; onClose: () => void }) {
  const { leagues, reload } = useMyLeagues();
  useEffect(() => {
    if (open) void reload();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet open={open} onClose={onClose} title="Your leagues">
      <div className="stack">
        <LeagueList leagues={leagues} currentId={currentId} onPick={onClose} />
        <Link className="btn btn-ghost btn-block" to="/" onClick={onClose}>
          Find another league or start one
        </Link>
      </div>
    </Sheet>
  );
}

function LeagueHeader({ league, onSignIn, onSwitch }: { league: LeagueDetail; onSignIn: () => void; onSwitch: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const current = league.weeks.find((w) => w.week === league.currentWeek);
  const lastLocked = [...league.weeks].reverse().find((w) => w.locked);
  // A week stays live (stats still moving) for a week after it locks.
  const live = lastLocked?.lockAt && Date.now() < Date.parse(lastLocked.lockAt) + 7 * 86_400_000 ? lastLocked : null;
  // A scheduled draft is the next big moment until it starts.
  const draftSoon = league.draftStatus === 'pre' && league.draftAt != null;
  const draftCountdown = fmtCountdown(league.draftAt);
  // Game-time locks: before the week, count down to its first kickoff; once it's under way, to the next one.
  const underway = current?.locked ?? false;
  const target = underway ? (current?.nextLockAt ?? null) : (current?.lockAt ?? null);
  const countdown = fmtCountdown(target);
  const perGame = league.lockMode === 'game' && current != null && current.closeAt !== current.lockAt;
  const heading = !current
    ? ''
    : underway
      ? target
        ? `${current.label} · next kickoff`
        : `${current.label} · last games on`
      : perGame
        ? `${current.label} kicks off`
        : `${current.label} lineups lock`;

  return (
    <div className="league-head">
      <div className="league-title">
        <div className="grow">
          <h1>
            <button className="league-switch" onClick={onSwitch} aria-haspopup="dialog">
              <span className="ellipsis">{league.name}</span>
              <ChevronDown size={22} aria-hidden="true" />
              <span className="sr-only"> (switch league)</span>
            </button>
          </h1>
          <p className="muted small">
            {league.season} season · {league.teams.length}/{league.maxTeams} managers · {league.rosterSize}-player rosters
          </p>
        </div>
      </div>
      <div className="week-banner">
        <span className="icon">
          <Clock3 size={20} />
        </span>
        <div className="grow">
          {draftSoon ? (
            <>
              <div className="small muted">Draft starts</div>
              <div className="countdown">
                {draftCountdown === 'now' ? 'Any minute' : `in ${draftCountdown}`}
                <span className="muted small" style={{ fontWeight: 500, marginLeft: 8 }}>
                  {fmtDateTime(league.draftAt)}
                </span>
              </div>
            </>
          ) : current ? (
            <>
              <div className="small muted">{heading}</div>
              <div className="countdown">
                {underway && !target ? 'Lineups lock at kickoff' : countdown === 'now' ? 'Any minute' : countdown ? `in ${countdown}` : 'Not scheduled'}
                <span className="muted small" style={{ fontWeight: 500, marginLeft: 8 }}>
                  {target ? fmtDateTime(target) : ''}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="small muted">Season complete</div>
              <div className="countdown">The gallery is closed 🏆</div>
            </>
          )}
        </div>
        {live ? <span className="pill-live">{live.short}</span> : null}
        {league.myTeamId == null && (
          <button className="btn btn-small btn-gold" onClick={onSignIn}>
            Sign in
          </button>
        )}
      </div>
    </div>
  );
}

function LeagueMenu({
  league,
  reload,
  open,
  presetTeamId,
  onClose,
  onSwitch,
}: LeagueContext & { open: boolean; presetTeamId: number | null; onClose: () => void; onSwitch: () => void }) {
  const action = useAction();
  const toast = useToast();
  const navigate = useNavigate();
  const { account, view } = useAccount();
  const me = league.teams.find((t) => t.id === league.myTeamId);
  const viaAccount = me != null && (view?.teams.some((t) => t.team.id === me.id) ?? false);
  const link = league.inviteCode ? `${window.location.origin}/join/${league.inviteCode}` : null;
  const presetIsPinTeam = league.teams.some((t) => t.id === presetTeamId && t.claimed && !t.hasAccount);
  const install = useInstallAction();

  const share = async () => {
    if (!link) return;
    const text = `Join ${league.name} on Mona Lisa — invite code ${league.inviteCode}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: league.name, text, url: link });
        return;
      } catch {
        // Cancelled or unsupported: fall through to copying.
      }
    }
    await navigator.clipboard?.writeText(link);
    toast('Invite link copied', '📋');
  };

  const afterSignIn = async () => {
    await reload();
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={me ? 'Your account' : 'Sign in'}>
      <div className="stack">
        {me ? (
          <>
            <div className="row">
              <TeamAvatar team={me} size={52} ring />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="small muted">Signed in as</div>
                <strong className="block ellipsis" style={{ fontSize: 18 }}>
                  {me.name}
                </strong>
                <div className="small muted ellipsis">
                  {me.managerName}
                  {me.isCommissioner ? ' · commissioner 🎩' : me.isCoCommissioner ? ' · co-commissioner 🎩' : ''}
                </div>
              </div>
            </div>
            {account && !viaAccount && (
              <button
                className="btn btn-ghost btn-block"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    setAccountView(await api<AccountView>('/account/link', { body: { teamIds: [me.id] } }));
                    toast(`Added to ${account.username}`, '✅');
                  })
                }
              >
                Add this team to {account.username}
              </button>
            )}
            {link && (
              <button className="btn btn-gold btn-block" onClick={() => void share()}>
                <Share2 size={18} /> Invite managers · {league.inviteCode}
              </button>
            )}
          </>
        ) : account ? (
          <div className="stack-sm">
            <p className="small">
              Signed in as <strong>{account.username}</strong>, with no team in this league yet.
            </p>
            <ClaimTeamList league={league} onDone={afterSignIn} />
            <TeamPinForm
              league={league}
              presetTeamId={presetTeamId}
              onDone={afterSignIn}
              intro="Already set a team PIN for your team? Pick it and enter that PIN once: it joins your account."
            />
            <p className="small muted">Team not listed? Ask the commissioner to add it or unlink it.</p>
          </div>
        ) : (
          <div className="stack-sm">
            <AccountGate
              onDone={(v) => {
                if (v.teams.some((t) => t.leagueId === league.id)) void afterSignIn();
                else void reload();
              }}
            />
            <details className="small" open={presetIsPinTeam}>
              <summary className="muted">Sign in with a team PIN instead</summary>
              <TeamPinForm league={league} presetTeamId={presetTeamId} onDone={afterSignIn} />
            </details>
          </div>
        )}

        <div className="list">
          <button
            className="list-row"
            style={{ background: 'none', border: 0, font: 'inherit', color: 'var(--text)', cursor: 'pointer', textAlign: 'left' }}
            onClick={onSwitch}
          >
            <ArrowLeftRight size={18} /> <span className="grow">Switch league</span>
          </button>
          {account && (
            <Link className="list-row" to="/account" style={{ color: 'var(--text)' }} onClick={onClose}>
              <UserRound size={18} /> <span className="grow">Account · {account.username}</span>
            </Link>
          )}
          <Link className="list-row" to={`/l/${league.id}/profile`} style={{ color: 'var(--text)' }} onClick={onClose}>
            <Palette size={18} /> <span className="grow">{me ? 'Customize your team & app colors' : 'App colors'}</span>
          </Link>
          <ModeRow />
          <SoundRows />
          {league.tradeMode !== 'off' && (
            <Link className="list-row" to={`/l/${league.id}/trades`} style={{ color: 'var(--text)' }} onClick={onClose}>
              <ArrowLeftRight size={18} /> <span className="grow">Trades</span>
              {league.tradesWaiting > 0 && <span className="count-badge">{league.tradesWaiting}</span>}
            </Link>
          )}
          <Link className="list-row" to={`/l/${league.id}/history`} style={{ color: 'var(--text)' }} onClick={onClose}>
            <Trophy size={18} /> <span className="grow">Trophy room</span>
          </Link>
          {league.draftStatus === 'complete' && (
            <Link className="list-row" to={`/l/${league.id}/paths`} style={{ color: 'var(--text)' }} onClick={onClose}>
              <Route size={18} /> <span className="grow">Playoff paths & title odds</span>
            </Link>
          )}
          <Link className="list-row" to={`/l/${league.id}/mock`} style={{ color: 'var(--text)' }} onClick={onClose}>
            <Bot size={18} /> <span className="grow">Mock draft</span>
          </Link>
          <Link className="list-row" to={`/l/${league.id}/boards`} style={{ color: 'var(--text)' }} onClick={onClose}>
            <Printer size={18} /> <span className="grow">Print & share boards</span>
          </Link>
          {!install.installed && (
            <button
              className="list-row"
              style={{ background: 'none', border: 0, font: 'inherit', cursor: 'pointer', textAlign: 'left', color: 'var(--text)', width: '100%' }}
              onClick={() => void install.start()}
            >
              <Smartphone size={18} /> <span className="grow">Add to home screen</span>
            </button>
          )}
          <Link className="list-row" to={`/l/${league.id}/rules`} style={{ color: 'var(--text)' }}>
            <BookOpen size={18} /> <span className="grow">League rules & scoring</span>
          </Link>
          {league.isCommissioner && (
            <Link className="list-row" to={`/l/${league.id}/settings`} style={{ color: 'var(--text)' }}>
              <Settings size={18} /> <span className="grow">Commissioner settings</span>
            </Link>
          )}
          {(me || account) && (
            <button
              className="list-row btn-link danger"
              style={{ background: 'none', border: 0, borderTop: '1px solid var(--line)', font: 'inherit', cursor: 'pointer', textAlign: 'left' }}
              onClick={() =>
                void action.run(async () => {
                  if (account && (viaAccount || !me)) await signOutAccount();
                  else await api(`/leagues/${league.id}/logout`, { body: {} });
                  await reload();
                  onClose();
                  navigate(`/l/${league.id}`);
                })
              }
            >
              <LogOut size={18} />{' '}
              <span className="grow">{account && (viaAccount || !me) ? `Sign out of ${account.username}` : 'Sign out of this team'}</span>
            </button>
          )}
        </div>
        <ErrorNote error={action.error} />
      </div>
      {install.sheet}
    </Sheet>
  );
}

/** Unclaimed teams (imported from Sleeper, added by the commissioner or unlinked): tap yours to take it. */
function ClaimTeamList({ league, onDone }: { league: LeagueDetail; onDone: () => Promise<void> }) {
  const open = league.teams.filter((t) => !t.claimed);
  const action = useAction();
  const toast = useToast();
  const { reload: reloadAccount } = useAccount();
  if (open.length === 0) return null;
  return (
    <div className="stack-sm">
      <p className="small">
        <strong>Find your team</strong> and tap <em>This is me</em>.
      </p>
      <ul className="list">
        {open.map((t) => (
          <li key={t.id} className="list-row">
            <TeamAvatar team={t} />
            <div className="grow" style={{ minWidth: 0 }}>
              <strong className="block ellipsis">{t.name}</strong>
              <span className="small muted ellipsis block">{t.managerName}</span>
            </div>
            <button
              className="btn btn-small"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  if (!window.confirm(`Claim ${t.name} (${t.managerName}) as your team?`)) return;
                  await api(`/leagues/${league.id}/claim`, { body: { teamId: t.id } });
                  await reloadAccount();
                  await onDone();
                  toast(`${t.name} is yours`, '✅');
                })
              }
            >
              This is me
            </button>
          </li>
        ))}
      </ul>
      <ErrorNote error={action.error} />
    </div>
  );
}

/** Sign in to a team with its team PIN (teams from before accounts). Signed in to an account, it joins the account. */
function TeamPinForm({
  league,
  presetTeamId,
  onDone,
  intro,
}: {
  league: LeagueDetail;
  presetTeamId: number | null;
  onDone: () => Promise<void>;
  intro?: string;
}) {
  const pinTeams = league.teams.filter((t) => t.claimed && !t.hasAccount);
  const [teamId, setTeamId] = useState<number | ''>('');
  useEffect(() => {
    if (presetTeamId != null && pinTeams.some((t) => t.id === presetTeamId)) setTeamId(presetTeamId);
  }, [presetTeamId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pin, setPin] = useState('');
  const action = useAction();
  const toast = useToast();
  const { reload: reloadAccount } = useAccount();

  if (pinTeams.length === 0) return null;
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (teamId === '') return;
        void action.run(async () => {
          const res = await api<{ linked: boolean }>(`/leagues/${league.id}/login`, { body: { teamId, pin } });
          setPin('');
          await reloadAccount();
          await onDone();
          toast(res.linked ? 'Team added to your account' : 'Welcome back', res.linked ? '✅' : '👋');
        });
      }}
    >
      {intro && <p className="small muted">{intro}</p>}
      <Field label="Your team">
        <select value={teamId} onChange={(e) => setTeamId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Choose…</option>
          {pinTeams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Team PIN">
        <input type="password" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} />
      </Field>
      <ErrorNote error={action.error} />
      <button className="btn btn-gold btn-block" disabled={action.busy || teamId === '' || pin.length < 4}>
        Sign in to team
      </button>
    </form>
  );
}
