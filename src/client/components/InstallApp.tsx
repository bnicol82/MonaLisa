import { useState } from 'react';
import { Download, EllipsisVertical, Share, SquarePlus, X } from 'lucide-react';
import { Sheet } from './Sheet';
import { iosOtherBrowser, useInstall } from '../install';

const DISMISS_KEY = 'monalisa:install-card-hidden';

/** The "Add to home screen" steps for phones without an install prompt (every iPhone and iPad). */
function InstallSteps({ platform }: { platform: 'ios' | 'android' | 'desktop' }) {
  if (platform === 'ios') {
    const other = iosOtherBrowser();
    return (
      <ol className="install-steps">
        <li>
          <span className="install-icon">
            <Share size={18} />
          </span>
          <span>
            Tap <strong>Share</strong> {other ? 'in the address bar' : 'in Safari’s toolbar'} (on newer iPhones, tap <strong>•••</strong>{' '}
            first).
          </span>
        </li>
        <li>
          <span className="install-icon">
            <SquarePlus size={18} />
          </span>
          <span>
            Scroll down and tap <strong>Add to Home Screen</strong>.
          </span>
        </li>
        <li>
          <span className="install-icon">✓</span>
          <span>
            Tap <strong>Add</strong>. Mona Lisa opens full screen from its icon, and phone alerts work from there.
          </span>
        </li>
      </ol>
    );
  }
  return (
    <ol className="install-steps">
      <li>
        <span className="install-icon">
          <EllipsisVertical size={18} />
        </span>
        <span>
          Open the browser menu ({platform === 'android' ? <strong>⋮</strong> : 'the ⋮ or install icon in the address bar'}).
        </span>
      </li>
      <li>
        <span className="install-icon">
          <Download size={18} />
        </span>
        <span>
          Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
        </span>
      </li>
      <li>
        <span className="install-icon">✓</span>
        <span>
          Tap <strong>Install</strong>. Mona Lisa gets its own icon and opens full screen.
        </span>
      </li>
    </ol>
  );
}

/** A button that installs Mona Lisa (Android) or shows how (iPhone). Hidden once it's on the Home Screen. */
export function useInstallAction() {
  const install = useInstall();
  const [steps, setSteps] = useState(false);
  const start = async () => {
    if (!(await install.prompt())) setSteps(true);
  };
  const sheet = (
    <Sheet open={steps} onClose={() => setSteps(false)} title="Add Mona Lisa to your home screen">
      <div className="stack">
        <InstallSteps platform={install.platform} />
        <button className="btn btn-gold" onClick={() => setSteps(false)}>
          Got it
        </button>
      </div>
    </Sheet>
  );
  return { ...install, start, sheet };
}

/** The Home page card: shown until Mona Lisa is installed or the card is closed. */
export function InstallCard() {
  const install = useInstallAction();
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');
  if (install.installed || hidden) return install.sheet;
  return (
    <>
      <div className="install-card">
        <img src="/icon-192.png" alt="" width={44} height={44} className="install-app-icon" />
        <div className="grow">
          <strong>Get the app</strong>
          <p className="small muted" style={{ margin: 0 }}>
            Add Mona Lisa to your home screen: one tap to open, full screen{install.platform === 'ios' ? ', and phone alerts on iPhone' : ''}.
          </p>
        </div>
        <button className="btn btn-small btn-gold" onClick={() => void install.start()}>
          <Download size={16} /> Add
        </button>
        <button
          className="icon-btn install-close"
          aria-label="Hide this"
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, '1');
            setHidden(true);
          }}
        >
          <X size={16} />
        </button>
      </div>
      {install.sheet}
    </>
  );
}
