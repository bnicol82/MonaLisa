import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, KeyRound, LogIn, MessageSquareText, UserPlus } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { setAccountView, useAccount } from '../account';
import { Card, ErrorNote, Field, Segmented, TeamAvatar } from './ui';
import { useToast } from './Toast';
import {
  ACCOUNT_PIN_MAX,
  PHONE_HINT,
  USERNAME_MAX,
  accountPinProblem,
  normalizePhone,
  usernameProblem,
} from '../../shared/account';
import type { AccountView, LeagueTeam } from '../../shared/types';

type Mode = 'signin' | 'signup' | 'recover';

/**
 * Sign in to a Mona Lisa account, make one, or reset a forgotten PIN. `onDone` runs once the
 * browser is signed in.
 */
export function AccountGate({ initial = 'signin', onDone }: { initial?: 'signin' | 'signup'; onDone?: (view: AccountView) => void }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [username, setUsername] = useState('');
  const toast = useToast();
  const done = (view: AccountView, welcome: string) => {
    setAccountView(view);
    toast(welcome, '👋');
    onDone?.(view);
  };

  if (mode === 'recover') {
    return <RecoverForm username={username} setUsername={setUsername} onBack={() => setMode('signin')} onDone={(v) => done(v, 'New PIN saved')} />;
  }
  return (
    <div className="stack-sm">
      <Segmented
        label="Account"
        fill
        value={mode}
        onChange={setMode}
        options={[
          { value: 'signin', label: 'Sign in' },
          { value: 'signup', label: 'Create account' },
        ]}
      />
      {mode === 'signin' ? (
        <SignInForm
          username={username}
          setUsername={setUsername}
          onForgot={() => setMode('recover')}
          onDone={(v) => done(v, `Welcome back, ${v.account?.username ?? ''}`)}
        />
      ) : (
        <SignUpForm username={username} setUsername={setUsername} onDone={(v) => done(v, `Welcome, ${v.account?.username ?? ''}`)} />
      )}
    </div>
  );
}

function UsernameInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete="username"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      maxLength={USERNAME_MAX + 10}
      autoFocus={autoFocus}
      required
    />
  );
}

function PinInput({
  value,
  onChange,
  isNew,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  isNew?: boolean;
  label?: string;
}) {
  return (
    <input
      type="password"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={ACCOUNT_PIN_MAX}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      autoComplete={isNew ? 'new-password' : 'current-password'}
      aria-label={label}
      required
    />
  );
}

/** Teams this browser signed in to by team PIN, to bring into the account (all ticked to start). */
function useDevicePicks() {
  const { view } = useAccount();
  const teams = view?.deviceTeams ?? [];
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const picked = teams.filter((t) => !skipped.has(t.team.id)).map((t) => t.team.id);
  const toggle = (id: number) =>
    setSkipped((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const list =
    teams.length > 0 ? (
      <fieldset className="device-picks">
        <legend className="small muted">Add the teams on this device to your account</legend>
        {teams.map((t) => (
          <label key={t.team.id} className="device-pick">
            <input type="checkbox" checked={!skipped.has(t.team.id)} onChange={() => toggle(t.team.id)} />
            <TeamAvatar team={t.team} size={30} />
            <span className="grow" style={{ minWidth: 0 }}>
              <strong className="block ellipsis">{t.team.name}</strong>
              <span className="small muted block ellipsis">{t.leagueName}</span>
            </span>
          </label>
        ))}
      </fieldset>
    ) : null;
  return { picked, list };
}

function SignInForm({
  username,
  setUsername,
  onForgot,
  onDone,
}: {
  username: string;
  setUsername: (v: string) => void;
  onForgot: () => void;
  onDone: (v: AccountView) => void;
}) {
  const [pin, setPin] = useState('');
  const action = useAction();
  const device = useDevicePicks();
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          const view = await api<AccountView>('/account/login', { body: { username, pin, linkTeamIds: device.picked } });
          setPin('');
          onDone(view);
        });
      }}
    >
      <Field label="Username">
        <UsernameInput value={username} onChange={setUsername} />
      </Field>
      <Field label="PIN">
        <PinInput value={pin} onChange={setPin} />
      </Field>
      {device.list}
      <ErrorNote error={action.error} />
      <button className="btn btn-gold btn-block" disabled={action.busy || !username.trim() || pin.length < 4}>
        <LogIn size={18} /> {action.busy ? 'Signing in…' : 'Sign in'}
      </button>
      <button type="button" className="btn-link small" onClick={onForgot} style={{ alignSelf: 'center' }}>
        Forgot your PIN?
      </button>
    </form>
  );
}

function SignUpForm({
  username,
  setUsername,
  onDone,
}: {
  username: string;
  setUsername: (v: string) => void;
  onDone: (v: AccountView) => void;
}) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [phone, setPhone] = useState('');
  const action = useAction();
  const device = useDevicePicks();
  const nameProblem = username.trim() ? usernameProblem(username) : null;
  const pinProblem = pin.length >= 4 ? accountPinProblem(pin) : null;
  const mismatch = again.length >= pin.length && again !== pin && again.length > 0;
  const phoneProblem = phone.trim() && phone.replace(/\D/g, '').length >= 10 && !normalizePhone(phone) ? PHONE_HINT : null;
  const ready = username.trim() && !usernameProblem(username) && !accountPinProblem(pin) && again === pin;
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          const view = await api<AccountView>('/account/signup', {
            body: { username: username.trim(), pin, phone: phone.trim() || null, linkTeamIds: device.picked },
          });
          onDone(view);
        });
      }}
    >
      <Field label="Pick a username" hint={nameProblem ?? 'Letters and numbers. This is how you sign in.'}>
        <UsernameInput value={username} onChange={setUsername} />
      </Field>
      <div className="form-grid">
        <Field label="Choose a PIN" hint={pinProblem ?? '4 to 8 digits.'}>
          <PinInput value={pin} onChange={setPin} isNew />
        </Field>
        <Field label="PIN again" hint={mismatch ? 'The PINs don’t match.' : undefined}>
          <PinInput value={again} onChange={setAgain} isNew label="PIN again" />
        </Field>
      </div>
      <Field label="Mobile number (optional)" hint={phoneProblem ?? 'Only for texting you a code if you forget your PIN. Nobody else sees it.'}>
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
      </Field>
      {device.list}
      <ErrorNote error={action.error} />
      <button className="btn btn-gold btn-block" disabled={action.busy || !ready}>
        <UserPlus size={18} /> {action.busy ? 'Creating…' : 'Create account'}
      </button>
    </form>
  );
}

function RecoverForm({
  username,
  setUsername,
  onBack,
  onDone,
}: {
  username: string;
  setUsername: (v: string) => void;
  onBack: () => void;
  onDone: (v: AccountView) => void;
}) {
  const { view } = useAccount();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const action = useAction();
  const back = (
    <button type="button" className="btn-link small row" onClick={onBack} style={{ gap: 4 }}>
      <ArrowLeft size={14} /> Back to sign in
    </button>
  );

  if (view && !view.sms) {
    return (
      <div className="stack-sm">
        {back}
        <h3 className="row" style={{ gap: 8 }}>
          <KeyRound size={18} /> Forgot your PIN?
        </h3>
        <p className="small">
          Resets by text aren’t switched on yet. Ask your commissioner to <strong>unlink your team</strong> (Commissioner settings →
          Teams). Then make a new account and claim your team again from the league’s invite link. Your roster and points stay
          with the team.
        </p>
      </div>
    );
  }

  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          if (!sentTo) {
            const res = await api<{ sentTo: string }>('/account/recover', { body: { username } });
            setSentTo(res.sentTo);
            return;
          }
          const v = await api<AccountView>('/account/recover/confirm', { body: { username, code, pin } });
          onDone(v);
        });
      }}
    >
      {back}
      <h3 className="row" style={{ gap: 8 }}>
        <MessageSquareText size={18} /> Reset your PIN by text
      </h3>
      <Field label="Username">
        <UsernameInput value={username} onChange={(v) => {
          setUsername(v);
          setSentTo(null);
        }} />
      </Field>
      {sentTo && (
        <>
          <p className="small muted">We texted a code to {sentTo}.</p>
          <div className="form-grid">
            <Field label="Code from the text">
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={10}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                autoFocus
                required
              />
            </Field>
            <Field label="New PIN" hint="4 to 8 digits.">
              <PinInput value={pin} onChange={setPin} isNew />
            </Field>
          </div>
        </>
      )}
      <ErrorNote error={action.error} />
      <button
        className="btn btn-gold btn-block"
        disabled={action.busy || !username.trim() || (sentTo != null && (code.length < 4 || accountPinProblem(pin) != null))}
      >
        {action.busy ? 'Working…' : sentTo ? 'Save new PIN' : 'Text me a code'}
      </button>
      {sentTo && (
        <button type="button" className="btn-link small" style={{ alignSelf: 'center' }} onClick={() => setSentTo(null)}>
          Send a new code
        </button>
      )}
    </form>
  );
}

/** Teams on this device by team PIN that the signed-in account doesn't have yet: one tap adds them. */
export function DeviceTeamsCard({ title }: { title?: ReactNode }) {
  const { view, account } = useAccount();
  const action = useAction();
  const toast = useToast();
  const teams: LeagueTeam[] = view?.deviceTeams ?? [];
  if (!account || teams.length === 0) return null;
  return (
    <Card title={title ?? 'Also on this device'}>
      <p className="small muted">
        You’re signed in to {teams.length === 1 ? 'this team' : 'these teams'} with a team PIN. Add {teams.length === 1 ? 'it' : 'them'} to{' '}
        <strong>{account.username}</strong> and you’ll never need that PIN again.
      </p>
      <div className="stack-sm">
        {teams.map((t) => (
          <div key={t.team.id} className="row">
            <TeamAvatar team={t.team} size={34} />
            <span className="grow" style={{ minWidth: 0 }}>
              <strong className="block ellipsis">{t.team.name}</strong>
              <span className="small muted block ellipsis">{t.leagueName}</span>
            </span>
          </div>
        ))}
      </div>
      <ErrorNote error={action.error} />
      <button
        className="btn btn-gold btn-block"
        disabled={action.busy}
        onClick={() =>
          void action.run(async () => {
            const v = await api<AccountView>('/account/link', { body: { teamIds: teams.map((t) => t.team.id) } });
            setAccountView(v);
            toast(teams.length === 1 ? 'Team added to your account' : 'Teams added to your account', '✅');
          })
        }
      >
        Add to my account
      </button>
    </Card>
  );
}

/** Keeps the account fresh when a screen mounts (e.g. after signing in to a team by PIN elsewhere). */
export function useFreshAccount() {
  const { reload } = useAccount();
  useEffect(() => {
    void reload().catch(() => {});
  }, [reload]);
}
