/**
 * The draft-room "pick is in" banner: each new pick is read out NFL-style on screen (and, if
 * the manager wants, out loud with the phone's voice).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Megaphone, MicOff, X } from 'lucide-react';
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

// ------------------------------------------------------------------ the banner

export function PickAnnouncer({ queue, onDone }: { queue: AnnouncedPick[]; onDone: () => void }) {
  const current = queue[0];
  const voice = useVoiceOn();
  // Hurry along when more picks are waiting.
  const ms = queue.length > 1 ? 2800 : 6500;
  useEffect(() => {
    if (!current) return;
    const id = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(id);
  }, [current, ms, onDone]);
  if (!current) return null;
  const { ann, player, team } = current;
  return (
    <div className="announce-wrap" role="status" aria-live="polite">
      <div key={current.pickNo} className={`announce ${current.mine ? 'mine' : ''}`} onClick={onDone}>
        <div className="announce-top">
          <span className="announce-kicker">The pick is in</span>
          <span className="tiny faint grow">{current.label}</span>
          {'speechSynthesis' in window && (
            <button
              type="button"
              className="icon-btn sm"
              aria-label={voice ? 'Stop reading picks aloud' : 'Read picks aloud'}
              aria-pressed={voice}
              onClick={(e) => {
                e.stopPropagation();
                setVoiceOn(!voice);
              }}
            >
              {voice ? <Megaphone size={15} /> : <MicOff size={15} />}
            </button>
          )}
          <button type="button" className="icon-btn sm" aria-label="Close" onClick={onDone}>
            <X size={15} />
          </button>
        </div>
        <p className="announce-lead">{ann.lead}</p>
        <div className="announce-team">
          {team && <TeamAvatar team={team} size={26} />}
          <span>
            <strong>{ann.team}</strong> {ann.verb}
          </span>
        </div>
        <div className="announce-player">
          {player && <Headshot player={player} size={58} />}
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="announce-name">{ann.player}</div>
            {ann.detail && <div className="announce-detail">{ann.detail}</div>}
            {ann.tag && <span className={`tag announce-tag ${ann.tag === 'Auto pick' ? 'tag-auto' : ''}`}>{ann.tag}</span>}
          </div>
        </div>
        <span className="announce-timer" style={{ animationDuration: `${ms}ms` }} aria-hidden="true" />
      </div>
    </div>
  );
}
