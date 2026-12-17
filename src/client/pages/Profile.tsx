import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ImagePlus, Moon, Sun, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAction } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Field, Segmented, TeamAvatar, teamGradient } from '../components/ui';
import { useToast } from '../components/Toast';
import { APP_THEMES, TEAM_COLORS, TEAM_EMOJIS, isEmoji } from '../../shared/profile';
import type { TeamSummary } from '../../shared/types';
import { saveTheme, savedTheme } from '../theme';
import { useMode } from '../components/ModeToggle';

type LogoTab = 'emoji' | 'photo' | 'initials' | 'sleeper';

/** Your team's look (logo, color, name, motto) for the whole league, and this device's app theme. */
export function ProfilePage() {
  const { league, reload } = useLeague();
  const [params] = useSearchParams();
  const teamId = Number(params.get('team')) || league.myTeamId;
  const team = league.teams.find((t) => t.id === teamId);
  const canEdit = team != null && (team.id === league.myTeamId || league.isCommissioner);

  return (
    <div className="stack">
      {team && canEdit ? (
        <TeamIdentity key={team.id} team={team} mine={team.id === league.myTeamId} leagueId={league.id} reload={reload} />
      ) : (
        <Empty emoji="🎨" title="Sign in to customize your team">
          Use the account button at the top right.
        </Empty>
      )}
      <ThemePicker />
    </div>
  );
}

function TeamIdentity({ team, mine, leagueId, reload }: { team: TeamSummary; mine: boolean; leagueId: string; reload: () => Promise<void> }) {
  const action = useAction();
  const toast = useToast();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);

  const startTab: LogoTab = team.logo === 'sleeper' ? 'sleeper' : team.logo;
  const [tab, setTab] = useState<LogoTab>(startTab);
  const [emoji, setEmoji] = useState(team.emoji ?? '🏈');
  const [customEmoji, setCustomEmoji] = useState('');
  const [photo, setPhoto] = useState<string | null>(null); // a new photo, not saved yet
  const [photoGone, setPhotoGone] = useState(false);
  const [color, setColor] = useState<string | null>(team.color);
  const [name, setName] = useState(team.name);
  const [managerName, setManagerName] = useState(team.managerName);
  const [motto, setMotto] = useState(team.motto ?? '');
  const [photoError, setPhotoError] = useState<string | null>(null);

  const photoUrl = photo ?? (photoGone ? null : team.photoUrl);
  const logo: TeamSummary['logo'] = tab === 'photo' && !photoUrl ? 'initials' : tab;
  const preview = { ...team, name: name.trim() || team.name, logo, emoji, photoUrl, color };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    try {
      setPhoto(await squarePhoto(file));
      setPhotoGone(false);
      setTab('photo');
    } catch {
      setPhotoError('That photo couldn’t be opened. Try another one.');
    }
  };

  const save = () =>
    action.run(async () => {
      const base = `/leagues/${leagueId}/teams/${team.id}`;
      if (photo) await api(`${base}/photo`, { method: 'PUT', body: { data: photo } });
      else if (photoGone && team.photoUrl) await api(`${base}/photo`, { method: 'DELETE' });
      await api(base, {
        method: 'PATCH',
        body: {
          name: name.trim() || team.name,
          managerName: managerName.trim() || team.managerName,
          motto: motto.trim() || null,
          color,
          logo: tab === 'emoji' ? { kind: 'emoji', emoji } : { kind: tab === 'photo' && !photoUrl ? 'initials' : tab },
        },
      });
      await reload();
      setPhoto(null);
      setPhotoGone(false);
      toast('Looking good', '🎨');
      navigate(`/l/${leagueId}/team/${team.id}`);
    });

  const tabs: { value: LogoTab; label: string }[] = [
    { value: 'emoji', label: 'Emoji' },
    { value: 'photo', label: 'Photo' },
    { value: 'initials', label: 'Initials' },
    ...(team.avatar ? [{ value: 'sleeper' as const, label: 'Sleeper' }] : []),
  ];

  return (
    <>
      <section className="profile-hero" style={{ ['--team-bg' as string]: teamGradient(preview, 160) }}>
        <TeamAvatar team={preview} size={92} ring />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="small muted">{mine ? 'Your team' : 'Editing as commissioner'}</div>
          <h2 className="profile-name">{preview.name}</h2>
          <div className="small muted ellipsis">{managerName.trim() || team.managerName}</div>
          {motto.trim() && <p className="team-motto">“{motto.trim()}”</p>}
        </div>
      </section>

      <Card title="Logo">
        <div className="stack-sm">
          <Segmented label="Logo type" fill value={tab} onChange={setTab} options={tabs} />
          {tab === 'emoji' && (
            <>
              <div className="emoji-grid" role="group" aria-label="Emoji logos">
                {TEAM_EMOJIS.map((e) => (
                  <button key={e} type="button" className={`emoji-pick ${emoji === e ? 'on' : ''}`} aria-pressed={emoji === e} onClick={() => setEmoji(e)}>
                    {e}
                  </button>
                ))}
              </div>
              <Field label="Or use any emoji" hint="Tap the box, then your keyboard’s emoji button.">
                <input
                  value={customEmoji}
                  maxLength={16}
                  placeholder="🦩"
                  onChange={(e) => {
                    setCustomEmoji(e.target.value);
                    if (isEmoji(e.target.value)) setEmoji(e.target.value.trim());
                  }}
                />
              </Field>
            </>
          )}
          {tab === 'photo' && (
            <div className="row wrap" style={{ gap: 12 }}>
              {photoUrl ? <img className="photo-preview" src={photoUrl} alt="Team photo" width={72} height={72} /> : null}
              <button type="button" className="btn btn-small" onClick={() => fileInput.current?.click()}>
                <ImagePlus size={16} /> {photoUrl ? 'Choose another photo' : 'Choose a photo'}
              </button>
              {photoUrl && (
                <button
                  type="button"
                  className="btn btn-small btn-ghost danger"
                  onClick={() => {
                    setPhoto(null);
                    setPhotoGone(true);
                  }}
                >
                  <Trash2 size={16} /> Remove
                </button>
              )}
              <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void pickPhoto(e.target.files?.[0])} />
              {!photoUrl && <p className="small muted" style={{ margin: 0, flexBasis: '100%' }}>A square crop from the middle of the photo is used.</p>}
              <ErrorNote error={photoError} />
            </div>
          )}
          {tab === 'initials' && <p className="small muted">Your team’s initials on your team color.</p>}
          {tab === 'sleeper' && <p className="small muted">The avatar from your Sleeper account.</p>}
        </div>
      </Card>

      <Card title="Team color">
        <div className="swatches" role="group" aria-label="Team color">
          <button
            type="button"
            className={`swatch ${color == null ? 'on' : ''}`}
            style={{ background: teamGradient({ name: preview.name, color: null }) }}
            aria-pressed={color == null}
            aria-label="Automatic"
            title="Automatic"
            onClick={() => setColor(null)}
          >
            {color == null ? <Check size={16} /> : <span className="swatch-auto">A</span>}
          </button>
          {TEAM_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`swatch ${color === c.id ? 'on' : ''}`}
              style={{ background: `linear-gradient(135deg, ${c.a}, ${c.b})` }}
              aria-pressed={color === c.id}
              aria-label={c.label}
              title={c.label}
              onClick={() => setColor(c.id)}
            >
              {color === c.id && <Check size={16} />}
            </button>
          ))}
        </div>
        <p className="small muted" style={{ margin: '10px 0 0' }}>
          Used for your logo, its ring and your team page.
        </p>
      </Card>

      <Card title="Name & motto">
        <div className="stack-sm">
          <Field label="Team name">
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Manager name">
            <input value={managerName} maxLength={60} onChange={(e) => setManagerName(e.target.value)} />
          </Field>
          <Field label="Motto" hint="Shown on your team page. Optional.">
            <input value={motto} maxLength={80} placeholder="Smile. We’re winning this." onChange={(e) => setMotto(e.target.value)} />
          </Field>
        </div>
      </Card>

      <div className="profile-actions">
        <ErrorNote error={action.error} />
        <div className="row end">
          <Link className="btn btn-ghost" to={`/l/${leagueId}/team/${team.id}`}>
            Cancel
          </Link>
          <button className="btn btn-gold" disabled={action.busy} onClick={() => void save()}>
            {action.busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </>
  );
}

function ThemePicker() {
  const [theme, setTheme] = useState(savedTheme);
  const [mode, setMode] = useMode();
  useEffect(() => saveTheme(theme), [theme]);
  return (
    <Card title="App colors">
      <p className="small muted" style={{ margin: '0 0 10px' }}>
        Just for you, on this device. Light mode is easier on the printer, and printing always uses it.
      </p>
      <div style={{ marginBottom: 12 }}>
        <Segmented
          label="Dark or light"
          fill
          value={mode}
          onChange={setMode}
          options={[
            { value: 'dark', label: <><Moon size={15} /> Dark</> },
            { value: 'light', label: <><Sun size={15} /> Light</> },
          ]}
        />
      </div>
      <div className="theme-grid" role="group" aria-label="App colors">
        {APP_THEMES.map((t) => (
          <button key={t.id} type="button" className={`theme-pick ${theme === t.id ? 'on' : ''}`} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>
            <span className="theme-bar" style={{ background: `linear-gradient(115deg, ${t.stops.join(', ')})` }} />
            <span className="row between">
              {t.label}
              {theme === t.id && <Check size={14} />}
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}

/** A centered square crop of the photo, 320 px, as a JPEG data URL (small enough to upload). */
async function squarePhoto(file: File, size = 320): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('empty image');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#151929';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}
