import { createContext, useContext, useState } from 'react';
import { Medal } from 'lucide-react';
import type { NflStandings } from '../shared/types';
import type { PlayoffMark } from '../shared/standings';
import { teamLogo } from './format';
import { nflTeamName } from '../shared/nfl';
import { seedChip, seedNote, type SeedNote } from '../shared/seeding';

/** The NFL playoff picture, loaded once per league page and shared (badges, Playoffs tab). */
export const NflContext = createContext<{ data: NflStandings | null; error: string | null; reload: () => Promise<void> }>({
  data: null,
  error: null,
  reload: async () => {},
});

export function useNfl() {
  return useContext(NflContext);
}

export function usePlayoffMark(team: string | null | undefined): PlayoffMark | null {
  const { data } = useNfl();
  return team ? (data?.marks[team] ?? null) : null;
}

/** Rest-risk / Wild Card bye note for players on this NFL team (labels only). */
export function useSeedNotes(currentWeek: number | null): (team: string | null | undefined) => SeedNote | null {
  const { data } = useNfl();
  return (team) => seedNote(team, data, currentWeek);
}

/** "😴 May rest" in Week 18, "🛋 WC bye" in the Wild Card week, for a lineup row. */
export function SeedChip({ note, week }: { note: SeedNote | null; week: number }) {
  const chip = seedChip(note, week);
  if (!chip) return null;
  return (
    <span className={`seed-chip ${chip.strong ? 'strong' : ''}`} title={chip.title}>
      {chip.text}
    </span>
  );
}

/** The NFL playoffs are under way (or over) and this team is out: its players won't score again. */
export function useEliminated(team: string | null | undefined): boolean {
  const { data } = useNfl();
  if (!data || data.phase === 'regular' || !team) return false;
  return !(team in data.marks);
}

/** A small medal next to players whose NFL team is in playoff position (or still alive). */
export function PlayoffBadge({ team }: { team: string | null | undefined }) {
  const mark = usePlayoffMark(team);
  if (!mark) return null;
  return (
    <span className="po-badge" title={mark.label} aria-label={`Playoff team: ${mark.label}`} role="img">
      <Medal size={11} strokeWidth={2.5} />
    </span>
  );
}

/** An NFL team logo with the abbreviation as a fallback. */
export function NflLogo({ team, size = 28 }: { team: string; size?: number }) {
  const [state, setState] = useState<'loading' | 'ok' | 'broken'>('loading');
  // The abbreviation sits underneath, so a slow or blocked logo never leaves a blank gap.
  return (
    <span
      className={`nfl-logo-fallback ${state === 'ok' ? 'has-logo' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
      aria-hidden="true"
    >
      {state !== 'ok' && team}
      {state !== 'broken' && (
        <img
          className={`nfl-logo ${state === 'ok' ? 'shown' : ''}`}
          src={teamLogo(team)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onLoad={() => setState('ok')}
          onError={() => setState('broken')}
        />
      )}
    </span>
  );
}

export { nflTeamName };
