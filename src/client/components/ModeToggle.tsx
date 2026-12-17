import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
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
