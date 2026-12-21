import { Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useMatch } from 'react-router-dom';
import { lazyPage } from './stale';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomePage } from './pages/Home';
import { JoinPage } from './pages/Join';
import { LeagueLayout } from './pages/LeagueLayout';
import { StandingsPage } from './pages/Standings';
import { TeamPage } from './pages/Team';
import { LivePage } from './pages/Live';
import { DraftPage } from './pages/Draft';
import { PlayersPage } from './pages/Players';
import { PlayoffsPage } from './pages/Playoffs';
import { ChatPage } from './pages/Chat';
import { Logo } from './components/Logo';
import { Empty, Loading } from './components/ui';

// Screens people open now and then load on first visit, keeping the first download small.
const CreateLeaguePage = lazyPage(() => import('./pages/CreateLeague').then((m) => ({ default: m.CreateLeaguePage })));
const AccountPage = lazyPage(() => import('./pages/Account').then((m) => ({ default: m.AccountPage })));
const TradesPage = lazyPage(() => import('./pages/Trades').then((m) => ({ default: m.TradesPage })));
const HistoryPage = lazyPage(() => import('./pages/History').then((m) => ({ default: m.HistoryPage })));
const BoardsPage = lazyPage(() => import('./pages/Boards').then((m) => ({ default: m.BoardsPage })));
const MockDraftPage = lazyPage(() => import('./pages/MockDraft').then((m) => ({ default: m.MockDraftPage })));
const PathsPage = lazyPage(() => import('./pages/Paths').then((m) => ({ default: m.PathsPage })));
const SettingsPage = lazyPage(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const RulesPage = lazyPage(() => import('./pages/Rules').then((m) => ({ default: m.RulesPage })));
const ProfilePage = lazyPage(() => import('./pages/Profile').then((m) => ({ default: m.ProfilePage })));

export function App() {
  const inLeague = useMatch('/l/:leagueId/*') != null;
  const location = useLocation();
  return (
    <div className={`app ${inLeague ? 'has-nav' : ''}`}>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Mona Lisa home">
          <Logo size={40} />
          <span className="brand-text">Mona Lisa</span>
        </Link>
        <div className="topbar-slot" id="topbar-slot" />
      </header>
      <main className="content">
        <ErrorBoundary resetKey={location.pathname}>
        <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/create" element={<CreateLeaguePage />} />
          <Route path="/join/:code" element={<JoinPage />} />
          <Route path="/join" element={<JoinPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/l/:leagueId" element={<LeagueLayout />}>
            <Route index element={<StandingsPage />} />
            <Route path="team/:teamId" element={<TeamPage />} />
            <Route path="draft" element={<DraftPage />} />
            <Route path="live" element={<LivePage />} />
            <Route path="players" element={<PlayersPage />} />
            <Route path="playoffs" element={<PlayoffsPage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="trades" element={<TradesPage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="boards" element={<BoardsPage />} />
            <Route path="mock" element={<MockDraftPage />} />
            <Route path="paths" element={<PathsPage />} />
            <Route path="activity" element={<Navigate to="../chat" replace />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="rules" element={<RulesPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
          <Route
            path="*"
            element={
              <Empty emoji="🖼️" title="This frame is empty">
                That page doesn’t exist. <Link to="/">Back to the gallery</Link>
              </Empty>
            }
          />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      <footer className="footer">
        Stats and projections from the{' '}
        <a href="https://docs.sleeper.com" target="_blank" rel="noreferrer">
          Sleeper API
        </a>
        . Made for the stretch run.
      </footer>
    </div>
  );
}
