import { useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, ErrorNote, Loading, PlayerLabel } from '../components/ui';
import type { PlayerInfo } from '../../shared/types';
import { fmtDateTime } from '../format';

interface Activity {
  transactions: { id: number; teamId: number; type: string; addPlayerId: string | null; dropPlayerId: string | null; createdAt: string }[];
  players: Record<string, PlayerInfo>;
}

export function ActivityPage() {
  const { league } = useLeague();
  const res = useApi<Activity>(`/leagues/${league.id}/transactions`);
  if (res.error) return <ErrorNote error={res.error} />;
  if (!res.data) return <Loading />;
  const teamName = (id: number) => league.teams.find((t) => t.id === id)?.name ?? 'Unknown team';
  const { transactions, players } = res.data;

  return (
    <Card title="Recent moves">
      {transactions.length === 0 ? (
        <p className="muted">No adds or drops yet.</p>
      ) : (
        <ul className="list">
          {transactions.map((t) => (
            <li key={t.id} className="activity">
              <div className="muted small">
                {fmtDateTime(t.createdAt)} · <strong>{teamName(t.teamId)}</strong>
              </div>
              {t.addPlayerId && (
                <div>
                  <span className="tx tx-add">+ Added</span> <PlayerLabel player={players[t.addPlayerId]} fallbackId={t.addPlayerId} />
                </div>
              )}
              {t.dropPlayerId && (
                <div>
                  <span className="tx tx-drop">− Dropped</span> <PlayerLabel player={players[t.dropPlayerId]} fallbackId={t.dropPlayerId} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
