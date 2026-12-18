import { useLeague } from './LeagueLayout';
import { Card } from '../components/ui';
import { ScoringTable } from '../components/ScoringTable';
import { STARTER_SLOTS } from '../../shared/rules';
import { fmtDateTime } from '../format';

export function RulesPage() {
  const { league } = useLeague();
  return (
    <div className="stack">
      <Card title="How Mona Lisa works">
        <ul className="bullets">
          <li>
            The league runs from <strong>{league.weeks[0]?.label}</strong> through the <strong>Super Bowl</strong> —{' '}
            {league.weeks.length} scoring weeks. The team with the most total points at the end wins.
          </li>
          <li>
            Each team rosters <strong>{league.rosterSize} players</strong>: {STARTER_SLOTS.length} starters and {league.benchSlots} bench
            spots{league.benchAuto ? ' (bench size is set by the number of managers)' : ''}.
          </li>
          <li>
            Starters: one <strong>{STARTER_SLOTS[0].label}</strong> slot, then three <strong>{STARTER_SLOTS[1].label}</strong> slots.
            Quarterbacks can only start in the first slot; kickers and defenses only in the other three.
          </li>
          <li>
            Rosters are filled by a snake draft.{' '}
            {league.waivers.mode === 'waivers'
              ? 'After that, rosters are locked except during weekly waivers: once each week’s games are done, teams take turns picking up one player (dropping one if full), lowest season points first. Each team gets a turn of a few hours during the day; once the day is full, the next teams go the following morning. The commissioner can add or drop for any team.'
              : league.allowFreeAgency
                ? 'After the draft, anyone not on a roster can be picked up.'
                : 'There are no free-agent pickups.'}
          </li>
          <li>
            {league.lockMode === 'game'
              ? 'Each player locks when his own game kicks off, so you can swap a player whose game hasn’t started (say, Sunday for Monday night) until then.'
              : 'Lineups lock for everyone at each week’s first kickoff.'}{' '}
            If you don’t set a lineup, last week’s carries over. Players whose teams are eliminated simply stop scoring — plan for
            the playoff bracket.
          </li>
          <li>Points come from Sleeper’s live NFL stats, using the scoring below.</li>
        </ul>
      </Card>

      <Card title={league.lockMode === 'game' ? 'Week starts (first kickoff)' : 'Lock times'}>
        <div className="table-scroll">
        <table className="table compact">
          <tbody>
            {league.weeks.map((w) => (
              <tr key={w.week}>
                <td>{w.label}</td>
                <td className="num">{fmtDateTime(w.lockAt)}</td>
                <td className="num">{w.locked ? <span className="badge">Locked</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      <Card title={`Scoring · ${league.scoringSource.startsWith('sleeper:') ? 'from the linked Sleeper league' : 'preset'}`}>
        <div className="table-scroll">
          <ScoringTable scoring={league.scoring} />
        </div>
      </Card>
    </div>
  );
}
