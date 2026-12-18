import { useState } from 'react';
import { BellOff, Moon, Sun, Volume2, VolumeX } from 'lucide-react';
import { setPlayOnSilent, setSoundOn, useSoundSettings } from '../sound';
import { saveMode, savedMode, type Mode } from '../theme';

/** Dark or light mode for this device (light is easier on the printer). */
export function useMode(): [Mode, (m: Mode) => void] {
  const [mode, setMode] = useState<Mode>(savedMode);
  return [
    mode,
    (m) => {
      saveMode(m);
      setMode(m);
    },
  ];
}

/** A row for menus: "Light mode" with an on/off switch. */
export function ModeRow() {
  const [mode, setMode] = useMode();
  const light = mode === 'light';
  return (
    <button
      type="button"
      className="list-row mode-row"
      role="switch"
      aria-checked={light}
      onClick={() => setMode(light ? 'dark' : 'light')}
    >
      {light ? <Sun size={18} /> : <Moon size={18} />}
      <span className="grow">Light mode</span>
      <span className={`switch ${light ? 'on' : ''}`} aria-hidden="true" />
    </button>
  );
}

/** A small icon button for the top bar. */
export function ModeButton() {
  const [mode, setMode] = useMode();
  const light = mode === 'light';
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
      onClick={() => setMode(light ? 'dark' : 'light')}
    >
      {light ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

/** Menu rows: sounds on/off, and (when on) whether to play with the iPhone on silent. */
export function SoundRows() {
  const { on, silent } = useSoundSettings();
  return (
    <>
      <button type="button" className="list-row mode-row" role="switch" aria-checked={on} onClick={() => setSoundOn(!on)}>
        {on ? <Volume2 size={18} /> : <VolumeX size={18} />}
        <span className="grow">Sounds</span>
        <span className={`switch ${on ? 'on' : ''}`} aria-hidden="true" />
      </button>
      {on && (
        <button type="button" className="list-row mode-row" role="switch" aria-checked={silent} onClick={() => setPlayOnSilent(!silent)}>
          <BellOff size={18} />
          <span className="grow">
            Play on silent
            <span className="block small muted">iPhone: hear the draft with the ring switch off</span>
          </span>
          <span className={`switch ${silent ? 'on' : ''}`} aria-hidden="true" />
        </button>
      )}
    </>
  );
}

/** A small speaker button (draft room): taps sounds on and off. */
export function SoundButton() {
  const { on } = useSoundSettings();
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={on ? 'Turn sounds off' : 'Turn sounds on'}
      aria-pressed={on}
      onClick={() => setSoundOn(!on)}
    >
      {on ? <Volume2 size={18} /> : <VolumeX size={18} />}
    </button>
  );
}
