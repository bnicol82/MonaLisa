import { Link, Navigate, Route, Routes, useMatch } from 'react-router-dom';
import { HomePage } from './pages/Home';
import { CreateLeaguePage } from './pages/CreateLeague';
import { JoinPage } from './pages/Join';
import { AccountPage } from './pages/Account';
import { LeagueLayout } from './pages/LeagueLayout';
import { StandingsPage } from './pages/Standings';
import { TeamPage } from './pages/Team';
import { LivePage } from './pages/Live';
import { DraftPage } from './pages/Draft';
import { PlayersPage } from './pages/Players';
import { PlayoffsPage } from './pages/Playoffs';
import { ChatPage } from './pages/Chat';
import { TradesPage } from './pages/Trades';
import { HistoryPage } from './pages/History';
import { BoardsPage } from './pages/Boards';
import { SettingsPage } from './pages/Settings';
import { RulesPage } from './pages/Rules';
import { ProfilePage } from './pages/Profile';
import { Logo } from './components/Logo';
import { Empty } from './components/ui';

export function App() {
  const inLeague = useMatch('/l/:leagueId/*') != null;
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
