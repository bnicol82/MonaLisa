import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Share } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { Card, ErrorNote } from './ui';
import { useToast } from './Toast';
import { disablePush, enablePush, loadPushStatus, notificationsBlocked, pushSupport } from '../push';
import { ALERT_KINDS, type AlertKind, type AlertPrefs, type PushStatus } from '../../shared/alerts';

/** Account page: turn phone alerts on for this device and pick which ones. */
export function AlertsCard() {
  const support = pushSupport();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const action = useAction();
  const toast = useToast();

  useEffect(() => {
    let live = true;
    loadPushStatus()
      .then((s) => live && setStatus(s))
      .catch(() => live && setUnavailable(true));
    return () => {
      live = false;
    };
  }, []);

  if (unavailable) return null;

  const turnOn = () =>
    action.run(async () => {
      if (!status) return;
      setStatus(await enablePush(status.publicKey));
      toast('Alerts are on for this phone 🔔');
    });
  const turnOff = () =>
    action.run(async () => {
      await disablePush();
      setStatus(await loadPushStatus());
    });
  const test = () =>
    action.run(async () => {
      const { sent } = await api<{ sent: number }>('/push/test', { body: {} });
      toast(sent ? 'Test alert sent. It should pop up in a moment.' : 'No phone answered. Try turning alerts off and on.');
    });
  const toggle = (kind: AlertKind) =>
    action.run(async () => {
      if (!status) return;
      const next = !status.prefs[kind];
      setStatus({ ...status, prefs: { ...status.prefs, [kind]: next } });
      const { prefs } = await api<{ prefs: AlertPrefs }>('/push/prefs', { method: 'PATCH', body: { [kind]: next } });
      setStatus((s) => (s ? { ...s, prefs } : s));
    });

  return (
    <Card title="Phone alerts">
      {support === 'ios-home-screen' ? (
        <div className="stack-sm">
          <p className="small">On iPhone, alerts work from the Home Screen app:</p>
          <ol className="small muted ol-steps">
            <li>
              Tap <Share size={14} aria-label="Share" /> Share at the bottom of Safari.
            </li>
            <li>Choose <strong>Add to Home Screen</strong>, then Add.</li>
            <li>Open Mona Lisa from your Home Screen and come back here.</li>
          </ol>
        </div>
      ) : support === 'unsupported' ? (
        <p className="small muted">This browser can’t show alerts. Try Safari on iPhone (from the Home Screen) or Chrome.</p>
      ) : !status ? (
        <p className="small muted">Checking…</p>
      ) : (
        <div className="stack-sm">
          <p className="small muted">
            Get a buzz before the draft, when your waiver turn comes up, on game day if a starter is out or on bye, and when the week’s results are in.
          </p>
          {status.thisDevice ? (
            <>
              <div className="setting-row">
                <BellRing size={18} style={{ color: 'var(--accent)' }} />
                <span className="grow">
                  <strong className="block">Alerts are on for this phone</strong>
                  <span className="small muted">
                    {status.devices > 1 ? `${status.devices} devices get your alerts.` : 'Turn them on on your other devices too.'}
                  </span>
                </span>
              </div>
              {ALERT_KINDS.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  className="list-row mode-row"
                  role="switch"
                  aria-checked={status.prefs[k.id]}
                  disabled={action.busy}
                  onClick={() => void toggle(k.id)}
                >
                  <span className="grow">
                    {k.label}
                    <span className="block small muted">{k.hint}</span>
                  </span>
                  <span className={`switch ${status.prefs[k.id] ? 'on' : ''}`} aria-hidden="true" />
                </button>
              ))}
              <div className="row wrap">
                <button className="btn btn-ghost" disabled={action.busy} onClick={() => void test()}>
                  <Bell size={16} /> Send a test
                </button>
                <button className="btn btn-ghost" disabled={action.busy} onClick={() => void turnOff()}>
                  <BellOff size={16} /> Turn off here
                </button>
              </div>
            </>
          ) : notificationsBlocked() ? (
            <p className="small">
              Notifications are blocked for Mona Lisa. Allow them in your phone’s Settings (Notifications → Mona Lisa), then come
              back.
            </p>
          ) : (
            <button className="btn btn-primary btn-block" disabled={action.busy} onClick={() => void turnOn()}>
              <Bell size={18} /> Turn on alerts
            </button>
          )}
          <ErrorNote error={action.error} />
        </div>
      )}
    </Card>
  );
}
