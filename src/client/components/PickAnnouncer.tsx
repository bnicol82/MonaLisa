/**
 * "The pick is in": the latest pick, read out NFL-style at the top of the On the Clock card.
 */
import type { PickAnnouncement } from '../../shared/announce';
import type { PlayerInfo, TeamSummary } from '../../shared/types';
import { Headshot } from './PlayerRow';
import { TeamAvatar } from './ui';

export interface AnnouncedPick {
  pickNo: number;
  label: string; // "Round 1 · Pick 1.05"
  ann: PickAnnouncement;
  player: PlayerInfo | null;
  team: TeamSummary | undefined;
  mine: boolean;
}

// ------------------------------------------------------------------ the callout

/** The latest pick, read NFL-style at the top of the On the Clock card. `fresh` = it just landed. */
export function PickCallout({ item, fresh }: { item: AnnouncedPick; fresh: boolean }) {
  const { ann, player, team } = item;
  return (
    <div className={`pick-callout ${fresh ? 'fresh' : ''} ${item.mine ? 'mine' : ''}`} role="status" aria-live="polite">
      <div className="pick-callout-top">
        <span className="announce-kicker">The pick is in</span>
        <span className="tiny faint grow">{item.label}</span>
      </div>
      <div className="pick-callout-body">
        {player ? <Headshot player={player} size={46} /> : team ? <TeamAvatar team={team} size={46} /> : null}
        <div className="grow" style={{ minWidth: 0 }}>
          <p className="pick-callout-lead">
            {ann.lead} <strong>{ann.team}</strong> {ann.verb}
          </p>
          <div className="announce-name">{ann.player}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {ann.detail && <span className="announce-detail">{ann.detail}</span>}
            {ann.tag && <span className={`tag ${ann.tag === 'Auto pick' ? 'tag-auto' : 'tag-irrelevant'}`}>{ann.tag}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
