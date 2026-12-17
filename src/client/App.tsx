import { Link, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/Home';
import { CreateLeaguePage } from './pages/CreateLeague';
import { JoinPage } from './pages/Join';
import { LeagueLayout } from './pages/LeagueLayout';
import { StandingsPage } from './pages/Standings';
import { TeamPage } from './pages/Team';
import { DraftPage } from './pages/Draft';
import { PlayersPage } from './pages/Players';
import { ActivityPage } from './pages/Activity';
import { SettingsPage } from './pages/Settings';
import { RulesPage } from './pages/Rules';

export function App() {
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Mona Lisa home">
          <span className="brand-mark">ML</span>
          <span className="brand-text">
            Mona Lisa
            <small>Playoff fantasy football</small>
          </span>
        </Link>
      </header>
      <main className="content">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/create" element={<CreateLeaguePage />} />
          <Route path="/join/:code" element={<JoinPage />} />
          <Route path="/join" element={<JoinPage />} />
          <Route path="/l/:leagueId" element={<LeagueLayout />}>
            <Route index element={<StandingsPage />} />
            <Route path="team/:teamId" element={<TeamPage />} />
            <Route path="draft" element={<DraftPage />} />
            <Route path="players" element={<PlayersPage />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="rules" element={<RulesPage />} />
          </Route>
          <Route path="*" element={<p className="muted">Page not found. <Link to="/">Go home</Link></p>} />
        </Routes>
      </main>
      <footer className="footer">
        Player stats from the <a href="https://docs.sleeper.com" target="_blank" rel="noreferrer">Sleeper API</a>.
      </footer>
    </div>
  );
}
