/**
 * "The pick is in": the latest pick, read out NFL-style at the top of the On the Clock card (and,
 * if the manager wants, out loud with the phone's voice).
 */
import { useSyncExternalStore } from 'react';
import { Megaphone, MicOff } from 'lucide-react';
import type { PickAnnouncement } from '../../shared/announce';
import type { PlayerInfo, TeamSummary } from '../../shared/types';
import { Headshot } from './PlayerRow';
import { TeamAvatar } from './ui';
import { soundOn } from '../sound';

export interface AnnouncedPick {
  pickNo: number;
  label: string; // "Round 1 · Pick 1.05"
  ann: PickAnnouncement;
  player: PlayerInfo | null;
  team: TeamSummary | undefined;
  mine: boolean;
}

// ------------------------------------------------------------------ reading picks aloud

const VOICE_KEY = 'monalisa:announce-voice';
const VOICE_CHANGED = 'monalisa:announce-voice-changed';

const voiceOn = () => {
  try {
    return localStorage.getItem(VOICE_KEY) !== '0';
  } catch {
    return true;
  }
};

function setVoiceOn(on: boolean) {
  try {
    localStorage.setItem(VOICE_KEY, on ? '1' : '0');
  } catch {
    // Not remembered; harmless.
  }
  if (!on) window.speechSynthesis?.cancel();
  window.dispatchEvent(new Event(VOICE_CHANGED));
}

function useVoiceOn() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(VOICE_CHANGED, cb);
      return () => window.removeEventListener(VOICE_CHANGED, cb);
    },
    voiceOn,
    () => true,
  );
}

/** Read a pick out loud, if this phone can and the manager has sounds and the voice on. */
export function speakPick(text: string, delayMs = 0) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth || !soundOn() || !voiceOn()) return;
  window.setTimeout(() => {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95;
    u.pitch = 0.9;
    synth.speak(u);
  }, delayMs);
}

// ------------------------------------------------------------------ the callout

/** The latest pick, read NFL-style at the top of the On the Clock card. `fresh` = it just landed. */
export function PickCallout({ item, fresh }: { item: AnnouncedPick; fresh: boolean }) {
  const voice = useVoiceOn();
  const { ann, player, team } = item;
  return (
    <div className={`pick-callout ${fresh ? 'fresh' : ''} ${item.mine ? 'mine' : ''}`} role="status" aria-live="polite">
      <div className="pick-callout-top">
        <span className="announce-kicker">The pick is in</span>
        <span className="tiny faint grow">{item.label}</span>
        {'speechSynthesis' in window && (
          <button
            type="button"
            className="icon-btn sm"
            aria-label={voice ? 'Stop reading picks aloud' : 'Read picks aloud'}
            aria-pressed={voice}
            onClick={() => setVoiceOn(!voice)}
          >
            {voice ? <Megaphone size={15} /> : <MicOff size={15} />}
          </button>
        )}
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
