import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BadgeCheck, LogOut } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { setAccountView, signOutAccount, useAccount } from '../account';
import { AccountGate, DeviceTeamsCard, useFreshAccount } from '../components/AccountForms';
import { FindLeagues } from '../components/MyLeagues';
import { AlertsCard } from '../components/AlertsCard';
import { Card, ErrorNote, Field, Loading, TeamAvatar } from '../components/ui';
import { useToast } from '../components/Toast';
import { ACCOUNT_PIN_MAX, PHONE_HINT, USERNAME_MAX, accountPinProblem, normalizePhone, usernameProblem } from '../../shared/account';
import { weekLabel } from '../../shared/weeks';
import type { AccountInfo, AccountView } from '../../shared/types';

export function AccountPage() {
  const { account, view, loading } = useAccount();
  const navigate = useNavigate();
  useFreshAccount();

  if (loading) return <Loading />;
  if (!account || !view) {
    return (
      <div className="stack narrow">
        <h1>Your account</h1>
        <Card>
          <p className="small muted">One username and PIN for every league you’re in, on any device.</p>
          <AccountGate onDone={() => navigate('/')} />
        </Card>
      </div>
    );
  }

  return (
    <div className="stack narrow">
      <div className="account-hero">
        <span className="badge-initial" aria-hidden="true">
          {account.username[0]?.toUpperCase()}
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="ellipsis">{account.username}</h1>
          <p className="small muted">One sign-in for all your leagues</p>
        </div>
      </div>

      <Card title="Your teams">
        {view.teams.length === 0 ? (
          <p className="small muted">No teams yet. Join a league with its invite code below, or start one from the home page.</p>
        ) : (
          <div className="stack-sm">
            {view.teams.map((t) => (
              <div key={t.team.id} className="league-tile">
                <Link to={`/l/${t.leagueId}`} className="league-tile-main">
                  <TeamAvatar team={t.team} size={44} />
                  <span className="grow" style={{ minWidth: 0 }}>
                    <strong className="block ellipsis">{t.leagueName}</strong>
                    <span className="small muted block ellipsis">
                      {t.team.name}
                      {t.team.isCommissioner ? ' · commissioner' : ''} · {t.season} · from {weekLabel(t.startWeek)}
                    </span>
                  </span>
                  <ArrowRight size={18} className="muted" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>

      <DeviceTeamsCard />

      <Card title="Add a team you already have">
        <p className="small muted">
          Have a team from before accounts? Find its league below and sign in with that team’s PIN one last time: the team moves
          into <strong>{account.username}</strong> and its old PIN is retired.
        </p>
        <FindLeagues />
      </Card>

      <AlertsCard />

      <SignInSettings account={account} sms={view.sms} />

      <button
        className="btn btn-ghost btn-block danger"
        onClick={() =>
          void signOutAccount().then(() => {
            navigate('/');
          })
        }
      >
        <LogOut size={18} /> Sign out on this device
      </button>
    </div>
  );
}

type Editing = 'username' | 'pin' | 'phone' | null;

/** Username, PIN and phone, each changed with the current PIN. */
function SignInSettings({ account, sms }: { account: AccountInfo; sms: boolean }) {
  const [editing, setEditing] = useState<Editing>(null);
  const [value, setValue] = useState('');
  const [again, setAgain] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const action = useAction();
  const verify = useAction();
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const toast = useToast();

  const start = (what: Editing) => {
    setEditing(what);
    setValue(what === 'username' ? account.username : what === 'phone' ? (account.phone ?? '') : '');
    setAgain('');
    setCurrentPin('');
    action.setError(null);
  };

  const problem =
    editing === 'username'
      ? value.trim()
        ? usernameProblem(value)
        : null
      : editing === 'pin'
        ? value.length >= 4
          ? accountPinProblem(value) ?? (again && again !== value ? 'The PINs don’t match.' : null)
          : null
        : editing === 'phone' && value.trim() && !normalizePhone(value)
          ? PHONE_HINT
          : null;
  const ready =
    currentPin.length >= 4 &&
    (editing === 'username'
      ? !usernameProblem(value)
      : editing === 'pin'
        ? !accountPinProblem(value) && again === value
        : !value.trim() || normalizePhone(value) != null);

  const save = () =>
    action.run(async () => {
      const body =
        editing === 'username' ? { username: value.trim() } : editing === 'pin' ? { pin: value } : { phone: value.trim() || null };
      const v = await api<AccountView>('/account', { method: 'PATCH', body: { currentPin, ...body } });
      setAccountView(v);
      setEditing(null);
      toast(editing === 'pin' ? 'PIN changed' : editing === 'phone' ? 'Phone saved' : 'Username changed', '✅');
    });

  const row = (what: Exclude<Editing, null>, label: string, shown: ReactNode, extra?: ReactNode) => (
    <div className="setting-row">
      <div className="grow">
        <div className="small muted">{label}</div>
        <div className="ellipsis">{shown}</div>
      </div>
      {extra}
      <button type="button" className="btn btn-small btn-ghost" onClick={() => (editing === what ? setEditing(null) : start(what))}>
        {editing === what ? 'Cancel' : what === 'phone' && !account.phone ? 'Add' : 'Change'}
      </button>
    </div>
  );

  return (
    <Card title="Sign-in & recovery">
      <div>
        {row('username', 'Username', <strong>{account.username}</strong>)}
        {row('pin', 'PIN', '••••')}
        {row(
          'phone',
          'Mobile for PIN resets',
          account.phone ? (
            <>
              {account.phone}{' '}
              {account.phoneVerified && (
                <span className="verified small">
                  <BadgeCheck size={14} style={{ verticalAlign: '-2px' }} /> checked
                </span>
              )}
            </>
          ) : (
            <span className="muted">None yet</span>
          ),
          sms && account.phone && !account.phoneVerified && editing == null ? (
            <button
              type="button"
              className="btn btn-small"
              disabled={verify.busy}
              onClick={() =>
                void verify.run(async () => {
                  const res = await api<{ sentTo: string }>('/account/phone/send', { body: {} });
                  setCodeSentTo(res.sentTo);
                  setCode('');
                })
              }
            >
              Check it
            </button>
          ) : null,
        )}
      </div>

      {codeSentTo && !account.phoneVerified && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void verify.run(async () => {
              setAccountView(await api<AccountView>('/account/phone/confirm', { body: { code } }));
              setCodeSentTo(null);
              toast('Phone checked', '✅');
            });
          }}
        >
          <input
            className="grow"
            aria-label={`Code texted to ${codeSentTo}`}
            placeholder={`Code sent to ${codeSentTo}`}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            maxLength={10}
          />
          <button className="btn btn-gold" disabled={verify.busy || code.length < 4}>
            Confirm
          </button>
        </form>
      )}
      <ErrorNote error={verify.error} />

      {editing && (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void save();
          }}
        >
          {editing === 'username' && (
            <Field label="New username" hint={problem ?? 'Letters and numbers. Signing in ignores capitals.'}>
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={USERNAME_MAX + 10}
                autoFocus
              />
            </Field>
          )}
          {editing === 'pin' && (
            <div className="form-grid">
              <Field label="New PIN" hint={problem ?? '4 to 8 digits.'}>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="new-password"
                  maxLength={ACCOUNT_PIN_MAX}
                  value={value}
                  onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
                  autoFocus
                />
              </Field>
              <Field label="New PIN again">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="new-password"
                  maxLength={ACCOUNT_PIN_MAX}
                  value={again}
                  onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))}
                />
              </Field>
            </div>
          )}
          {editing === 'phone' && (
            <Field
              label="Mobile number"
              hint={problem ?? (sms ? 'We text a code here if you forget your PIN. Leave it empty to remove it.' : 'Used to text you a code if you forget your PIN. Leave it empty to remove it.')}
            >
              <input type="tel" inputMode="tel" autoComplete="tel" value={value} onChange={(e) => setValue(e.target.value)} maxLength={30} autoFocus />
            </Field>
          )}
          <Field label="Your current PIN">
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="current-password"
              maxLength={ACCOUNT_PIN_MAX}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <ErrorNote error={action.error} />
          <button className="btn btn-gold btn-block" disabled={action.busy || !ready}>
            {action.busy ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}

      {!sms && (
        <p className="small muted">
          Forgot your PIN? Until resets by text are switched on, your commissioner can unlink your team so you can claim it again.
        </p>
      )}
    </Card>
  );
}
