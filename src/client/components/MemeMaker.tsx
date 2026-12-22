/**
 * The meme maker: original templates drawn in the browser with the league's own teams, logos,
 * scores, standings and eliminations (or your own photo with captions), sent to chat as a picture.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Send, Shuffle } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { Sheet } from './Sheet';
import { ErrorNote, Field, Loading, teamGradient } from './ui';
import { fmtPts1, initials } from '../format';
import { loadImage as openPhoto } from '../photo';
import type { ChatResponse, LeagueDetail, ScoresResponse, TeamSummary } from '../../shared/types';

const SIZE = 720;

type TemplateId = 'photo' | 'scoreboard' | 'eliminated' | 'breaking' | 'wanted' | 'champion' | 'cooked';

interface Facts {
  team: TeamSummary;
  rival: TeamSummary;
  rank: (t: TeamSummary) => number;
  total: (t: TeamSummary) => number;
  alive: (t: TeamSummary) => { alive: number; total: number } | null;
  leader: TeamSummary;
  last: TeamSummary;
  count: number;
}

interface Template {
  id: TemplateId;
  name: string;
  emoji: string;
  /** Needs a second team. */
  versus?: boolean;
  /** Who it's about when first opened. */
  pick: (f: Omit<Facts, 'team' | 'rival'>, me: TeamSummary | undefined) => [TeamSummary, TeamSummary];
  captions: (f: Facts) => [string, string];
}

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
const pts = (n: number) => `${fmtPts1(n)} pts`;
const other = (f: Omit<Facts, 'team' | 'rival'>, t: TeamSummary) => (t.id === f.leader.id ? f.last : f.leader);

const TEMPLATES: Template[] = [
  {
    id: 'photo',
    name: 'Your photo',
    emoji: '📷',
    pick: (f, me) => [me ?? f.leader, other(f, me ?? f.leader)],
    captions: (f) => ['When the waiver claim hits', `${f.team.name} sitting ${ord(f.rank(f.team))}`],
  },
  {
    id: 'scoreboard',
    name: 'Scoreboard',
    emoji: '📺',
    versus: true,
    pick: (f, me) => [me ?? f.leader, other(f, me ?? f.leader)],
    captions: (f) => {
      const diff = f.total(f.team) - f.total(f.rival);
      return [
        'Scoreboard.',
        diff === 0 ? 'Dead even. For now.' : `${diff > 0 ? f.team.name : f.rival.name} up by ${fmtPts1(Math.abs(diff))}`,
      ];
    },
  },
  {
    id: 'eliminated',
    name: 'Eliminated',
    emoji: '🪦',
    pick: (f, me) => {
      const worst = [...[f.leader, f.last]].sort((a, b) => (f.alive(a)?.alive ?? 99) - (f.alive(b)?.alive ?? 99))[0]!;
      return [worst.id === me?.id ? other(f, worst) : worst, f.leader];
    },
    captions: (f) => {
      const a = f.alive(f.team);
      return [`${f.team.name}`, a ? `${a.alive} of ${a.total} players left standing` : 'Pour one out'];
    },
  },
  {
    id: 'breaking',
    name: 'Breaking news',
    emoji: '🚨',
    pick: (f) => [f.last, f.leader],
    captions: (f) => [
      `${f.team.name} sits ${ord(f.rank(f.team))} of ${f.count}`,
      `Sources say ${f.team.managerName} is "fine, totally fine" · ${pts(f.total(f.team))}`,
    ],
  },
  {
    id: 'wanted',
    name: 'Wanted',
    emoji: '🤠',
    pick: (f, me) => [me && me.id !== f.leader.id ? f.leader : f.last, f.leader],
    captions: (f) => [
      f.rank(f.team) === 1 ? 'For stealing first place' : 'For crimes against fantasy football',
      `Reward: ${pts(f.total(f.team))}`,
    ],
  },
  {
    id: 'champion',
    name: 'Champion',
    emoji: '👑',
    pick: (f) => [f.leader, f.last],
    captions: (f) => [f.rank(f.team) === 1 ? 'Bow down.' : 'Champion (in my heart)', `${pts(f.total(f.team))} · ${ord(f.rank(f.team))} place`],
  },
  {
    id: 'cooked',
    name: 'I’m cooked',
    emoji: '🔥',
    pick: (f, me) => [me ?? f.last, f.leader],
    captions: (f) => {
      const back = f.total(f.leader) - f.total(f.team);
      const a = f.alive(f.team);
      return [
        `${f.team.name} is cooked`,
        back > 0 ? `${fmtPts1(back)} back${a ? ` with ${a.alive} players left` : ''}` : 'Wait… still in first?',
      ];
    },
  },
];

// ------------------------------------------------------------------ drawing

function colorsOf(team: TeamSummary): [string, string] {
  const found = teamGradient(team).match(/#[0-9a-fA-F]{3,8}|hsla?\([^)]*\)|rgba?\([^)]*\)/g) ?? [];
  return [found[0] ?? '#8d7bff', found[1] ?? found[0] ?? '#ff5d8f'];
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Team photos are on this site, so they can go into the picture; other logos are drawn. */
async function logoImages(teams: TeamSummary[]): Promise<Map<number, HTMLImageElement>> {
  const out = new Map<number, HTMLImageElement>();
  await Promise.all(
    teams.map(async (t) => {
      if (t.logo === 'photo' && t.photoUrl) {
        const img = await loadImage(t.photoUrl);
        if (img) out.set(t.id, img);
      }
    }),
  );
  return out;
}

function avatar(ctx: CanvasRenderingContext2D, team: TeamSummary, img: HTMLImageElement | undefined, cx: number, cy: number, r: number, opts: { square?: boolean } = {}) {
  ctx.save();
  ctx.beginPath();
  if (opts.square) ctx.rect(cx - r, cy - r, r * 2, r * 2);
  else ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  const [a, b] = colorsOf(team);
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (img) {
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (team.logo === 'emoji' && team.emoji) {
      ctx.font = `${Math.round(r * 1.1)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(team.emoji, cx, cy + r * 0.06);
    } else {
      ctx.font = `800 ${Math.round(r * 0.78)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.fillText(initials(team.name), cx, cy + r * 0.04);
    }
  }
  ctx.restore();
}

/** Text that shrinks to fit and wraps onto up to `lines` lines, centered at x. Returns the bottom y. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  opts: { size: number; min?: number; lines?: number; weight?: number; font?: string; fill: string; stroke?: string; upper?: boolean; align?: CanvasTextAlign },
): number {
  const t = opts.upper ? text.toUpperCase() : text;
  const family = opts.font ?? '"Arial Black", "Helvetica Neue", system-ui, sans-serif';
  const maxLines = opts.lines ?? 2;
  let size = opts.size;
  let rows: string[] = [];
  for (; size >= (opts.min ?? 18); size -= 2) {
    ctx.font = `${opts.weight ?? 900} ${size}px ${family}`;
    rows = [];
    let line = '';
    for (const word of t.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxWidth || !line) line = next;
      else {
        rows.push(line);
        line = word;
      }
    }
    if (line) rows.push(line);
    if (rows.length <= maxLines && rows.every((r) => ctx.measureText(r).width <= maxWidth)) break;
  }
  rows = rows.slice(0, maxLines);
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'top';
  const lh = size * 1.12;
  rows.forEach((row, i) => {
    if (opts.stroke) {
      ctx.lineWidth = Math.max(4, size / 8);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = opts.stroke;
      ctx.strokeText(row, x, y + i * lh);
    }
    ctx.fillStyle = opts.fill;
    ctx.fillText(row, x, y + i * lh);
  });
  return y + rows.length * lh;
}

function brand(ctx: CanvasRenderingContext2D, color = 'rgba(255,255,255,0.75)') {
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = color;
  ctx.fillText('🎨 Mona Lisa', SIZE - 18, SIZE - 14);
}

function draw(
  ctx: CanvasRenderingContext2D,
  id: TemplateId,
  f: Facts,
  top: string,
  bottom: string,
  logos: Map<number, HTMLImageElement>,
  photo: HTMLImageElement | null,
) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.filter = 'none';
  const W = SIZE;
  const img = (t: TeamSummary) => logos.get(t.id);
  const bg = (stops: [number, string][], x0 = 0, y0 = 0, x1 = 0, y1 = W) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [at, c] of stops) g.addColorStop(at, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, W);
  };

  if (id === 'photo') {
    // The classic: the picture fills the square, white captions top and bottom.
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, W, W);
    if (photo) {
      const s = Math.min(photo.naturalWidth, photo.naturalHeight);
      ctx.drawImage(photo, (photo.naturalWidth - s) / 2, (photo.naturalHeight - s) / 2, s, s, 0, 0, W, W);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '700 34px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('📷 Choose a photo below', W / 2, W / 2);
    }
    const cap = { size: 64, min: 26, fill: '#fff', stroke: '#000', upper: true, lines: 3, font: 'Impact, "Arial Black", "Helvetica Neue", sans-serif' };
    if (top.trim()) fitText(ctx, top, W / 2, 22, W - 50, cap);
    if (bottom.trim()) {
      // Measure first so the bottom caption sits on the bottom edge.
      const probe = document.createElement('canvas').getContext('2d')!;
      const h = fitText(probe, bottom, W / 2, 0, W - 50, cap);
      fitText(ctx, bottom, W / 2, W - 46 - h, W - 50, cap);
    }
    brand(ctx);
    return;
  }

  if (id === 'scoreboard') {
    bg([[0, '#101531'], [1, '#04050c']]);
    // Stadium lights
    for (const x of [120, 600]) {
      const l = ctx.createRadialGradient(x, 0, 10, x, 0, 380);
      l.addColorStop(0, 'rgba(255,255,255,0.28)');
      l.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = l;
      ctx.fillRect(0, 0, W, W);
    }
    fitText(ctx, top, W / 2, 34, W - 60, { size: 60, fill: '#fff', stroke: '#000', upper: true, lines: 2 });
    // Board
    ctx.fillStyle = '#0b0b0b';
    ctx.strokeStyle = '#ffc94d';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(40, 190, W - 80, 340, 26);
    ctx.fill();
    ctx.stroke();
    const side = (t: TeamSummary, cx: number) => {
      avatar(ctx, t, img(t), cx, 290, 70);
      fitText(ctx, t.name, cx, 372, 260, { size: 28, min: 16, fill: '#fff', lines: 2 });
      ctx.font = '900 76px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ff9f1c';
      ctx.shadowColor = '#ff9f1c';
      ctx.shadowBlur = 18;
      ctx.fillText(fmtPts1(f.total(t)), cx, 505);
      ctx.shadowBlur = 0;
    };
    side(f.team, 200);
    side(f.rival, 520);
    ctx.font = '900 40px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#ffc94d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VS', W / 2, 300);
    fitText(ctx, bottom, W / 2, 560, W - 60, { size: 52, fill: '#fff', stroke: '#000', upper: true, lines: 2 });
    brand(ctx);
    return;
  }

  if (id === 'eliminated') {
    bg([[0, '#3a3d48'], [1, '#121318']]);
    fitText(ctx, top, W / 2, 36, W - 60, { size: 58, fill: '#fff', stroke: '#000', upper: true });
    ctx.save();
    ctx.filter = 'grayscale(1) brightness(0.8)';
    avatar(ctx, f.team, img(f.team), W / 2, 340, 170);
    ctx.restore();
    // Stamp
    ctx.save();
    ctx.translate(W / 2, 340);
    ctx.rotate(-0.28);
    ctx.strokeStyle = '#e63946';
    ctx.lineWidth = 10;
    ctx.strokeRect(-300, -62, 600, 124);
    ctx.font = '900 92px "Arial Black", Impact, system-ui, sans-serif';
    ctx.fillStyle = '#e63946';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ELIMINATED', 0, 6);
    ctx.restore();
    fitText(ctx, bottom, W / 2, 560, W - 60, { size: 50, fill: '#fff', stroke: '#000', upper: true });
    brand(ctx);
    return;
  }

  if (id === 'breaking') {
    bg([[0, '#0f2a6b'], [1, '#04102e']], 0, 0, W, W);
    // Studio grid
    ctx.strokeStyle = 'rgba(120,170,255,0.12)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 460);
      ctx.stroke();
    }
    avatar(ctx, f.team, img(f.team), W / 2, 250, 160, { square: true });
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.strokeRect(W / 2 - 160, 90, 320, 320);
    ctx.fillStyle = '#d7263d';
    ctx.fillRect(0, 452, 300, 60);
    ctx.font = '900 34px "Arial Black", system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('BREAKING NEWS', 22, 483);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 512, W, 120);
    fitText(ctx, top, 24, 524, W - 48, { size: 44, min: 20, fill: '#0b1b44', upper: true, align: 'left', lines: 2 });
    ctx.fillStyle = '#ffc94d';
    ctx.fillRect(0, 632, W, 52);
    fitText(ctx, bottom, 24, 644, W - 48, { size: 26, min: 14, weight: 800, fill: '#111', lines: 1, align: 'left', font: 'system-ui, -apple-system, sans-serif' });
    brand(ctx);
    return;
  }

  if (id === 'wanted') {
    bg([[0, '#f1dcaa'], [1, '#d6b679']]);
    ctx.strokeStyle = '#5b3a1a';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 24, W - 48, W - 48);
    ctx.font = '900 110px Georgia, "Times New Roman", serif';
    ctx.fillStyle = '#3b2210';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('WANTED', W / 2, 44);
    ctx.save();
    ctx.filter = 'sepia(0.8) contrast(1.05)';
    avatar(ctx, f.team, img(f.team), W / 2, 315, 130, { square: true });
    ctx.restore();
    ctx.strokeStyle = '#3b2210';
    ctx.lineWidth = 6;
    ctx.strokeRect(W / 2 - 130, 185, 260, 260);
    fitText(ctx, f.team.name, W / 2, 462, W - 100, { size: 46, min: 22, fill: '#3b2210', font: 'Georgia, serif', upper: true, lines: 1 });
    fitText(ctx, top, W / 2, 524, W - 100, { size: 30, min: 16, weight: 700, fill: '#3b2210', font: 'Georgia, serif', lines: 2 });
    fitText(ctx, bottom, W / 2, 610, W - 100, { size: 42, min: 20, fill: '#7a1f12', font: 'Georgia, serif', upper: true, lines: 1 });
    brand(ctx, 'rgba(59,34,16,0.7)');
    return;
  }

  if (id === 'champion') {
    bg([[0, '#2b1a00'], [1, '#0d0800']]);
    ctx.save();
    ctx.translate(W / 2, 330);
    for (let i = 0; i < 24; i++) {
      ctx.rotate((Math.PI * 2) / 24);
      ctx.fillStyle = i % 2 ? 'rgba(255,201,77,0.16)' : 'rgba(255,160,40,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-40, -520);
      ctx.lineTo(40, -520);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffc94d';
    ctx.beginPath();
    ctx.arc(W / 2, 330, 158, 0, Math.PI * 2);
    ctx.stroke();
    avatar(ctx, f.team, img(f.team), W / 2, 330, 150);
    ctx.font = '120px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('👑', W / 2, 150);
    fitText(ctx, top, W / 2, 40, W - 60, { size: 46, fill: '#ffc94d', stroke: '#000', upper: true, lines: 1 });
    fitText(ctx, f.team.name, W / 2, 506, W - 60, { size: 56, fill: '#fff', stroke: '#000', upper: true, lines: 2 });
    fitText(ctx, bottom, W / 2, 630, W - 60, { size: 32, fill: '#ffc94d', weight: 800, lines: 1 });
    brand(ctx);
    return;
  }

  // cooked
  bg([[0, '#2a0500'], [0.55, '#8a1c00'], [1, '#ff7a00']]);
  ctx.font = '86px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let x = 40; x < W; x += 90) ctx.fillText('🔥', x, W + 18 - ((x / 90) % 2) * 22);
  avatar(ctx, f.team, img(f.team), W / 2, 330, 150);
  ctx.font = '84px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('🍳', W / 2 + 140, 440);
  fitText(ctx, top, W / 2, 34, W - 60, { size: 60, fill: '#fff', stroke: '#000', upper: true });
  fitText(ctx, bottom, W / 2, 506, W - 60, { size: 46, fill: '#fff', stroke: '#000', upper: true });
  brand(ctx);
}

// ------------------------------------------------------------------ the sheet

export function MemeMaker({
  league,
  open,
  onClose,
  text,
  onPosted,
  photo,
}: {
  league: LeagueDetail;
  open: boolean;
  onClose: () => void;
  /** What's typed in the message box; sent along with the meme. */
  text: string;
  onPosted: (res: ChatResponse) => void;
  /** A photo picked in chat: the meme maker opens on the "Your photo" template with it. */
  photo?: File | null;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Make a meme">
      {open && <MemeBody league={league} text={text} onPosted={onPosted} initialPhoto={photo ?? null} />}
    </Sheet>
  );
}

function MemeBody({
  league,
  text,
  onPosted,
  initialPhoto,
}: {
  league: LeagueDetail;
  text: string;
  onPosted: (res: ChatResponse) => void;
  initialPhoto: File | null;
}) {
  const scores = useApi<ScoresResponse>(`/leagues/${league.id}/scores`);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [templateId, setTemplateId] = useState<TemplateId>('scoreboard');
  const [teamId, setTeamId] = useState<number | null>(null);
  const [rivalId, setRivalId] = useState<number | null>(null);
  const [top, setTop] = useState('');
  const [bottom, setBottom] = useState('');
  const [logos, setLogos] = useState<Map<number, HTMLImageElement>>(new Map());
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const action = useAction();
  const template = TEMPLATES.find((t) => t.id === templateId)!;

  const base = useMemo(() => {
    const s = scores.data;
    if (!s || league.teams.length === 0) return null;
    const byId = new Map(league.teams.map((t) => [t.id, t]));
    const rows = s.standings.filter((r) => byId.has(r.teamId));
    const ranked = rows.length ? rows : league.teams.map((t, i) => ({ teamId: t.id, rank: i + 1, total: 0, weeks: {} }));
    return {
      rank: (t: TeamSummary) => ranked.find((r) => r.teamId === t.id)?.rank ?? ranked.length,
      total: (t: TeamSummary) => ranked.find((r) => r.teamId === t.id)?.total ?? 0,
      alive: (t: TeamSummary) => s.alive?.counts[t.id] ?? null,
      leader: byId.get(ranked[0]!.teamId)!,
      last: byId.get(ranked[ranked.length - 1]!.teamId)!,
      count: league.teams.length,
    };
  }, [scores.data, league.teams]);

  const me = league.teams.find((t) => t.id === league.myTeamId);
  const team = league.teams.find((t) => t.id === teamId);
  const rival = league.teams.find((t) => t.id === rivalId);

  // A template picks who it's about (and fills its captions) when it's chosen.
  const choose = (id: TemplateId, who?: { team: TeamSummary; rival: TeamSummary }) => {
    if (!base) return;
    const t = TEMPLATES.find((x) => x.id === id)!;
    const [a, b0] = who ? [who.team, who.rival] : t.pick(base, me);
    const b = b0.id === a.id ? (league.teams.find((x) => x.id !== a.id) ?? b0) : b0;
    setTemplateId(id);
    setTeamId(a.id);
    setRivalId(b.id);
    const [c1, c2] = t.captions({ ...base, team: a, rival: b });
    setTop(c1);
    setBottom(c2);
  };

  useEffect(() => {
    if (base && teamId == null) choose(initialPhoto ? 'photo' : 'scoreboard');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  useEffect(() => {
    void logoImages(league.teams).then(setLogos);
  }, [league.teams]);

  const pickPhoto = (file: File | null | undefined) => {
    if (!file) return;
    setPhotoError(null);
    openPhoto(file, true).then(setPhoto, () => setPhotoError('That photo couldn’t be opened. Try a different one.'));
  };
  useEffect(() => {
    pickPhoto(initialPhoto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPhoto]);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !base || !team || !rival) return;
    draw(ctx, templateId, { ...base, team, rival }, top, bottom, logos, photo);
  }, [templateId, base, team, rival, top, bottom, logos, photo]);

  if (scores.error) return <ErrorNote error={scores.error} />;
  if (!base || !team || !rival) return <Loading label="Warming up the meme machine…" />;

  const isPhoto = templateId === 'photo';
  const send = () =>
    action.run(async () => {
      if (isPhoto && !photo) throw new Error('Choose a photo first.');
      const data = canvas.current!.toDataURL('image/jpeg', 0.86);
      const res = await api<ChatResponse>(`/leagues/${league.id}/chat/meme`, {
        body: { data, width: SIZE, height: SIZE, title: (isPhoto ? 'Meme' : `${template.name}: ${team.name}`).slice(0, 120), body: text },
      });
      onPosted(res);
    });

  return (
    <div className="stack-sm meme-maker">
      <div className="meme-templates" role="radiogroup" aria-label="Template">
        {TEMPLATES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={t.id === templateId} className={`chip ${t.id === templateId ? 'on' : ''}`} onClick={() => choose(t.id)}>
            {t.emoji} {t.name}
          </button>
        ))}
      </div>
      <canvas ref={canvas} width={SIZE} height={SIZE} className="meme-canvas" aria-label="Meme preview" />
      {isPhoto && (
        <>
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn btn-ghost" onClick={() => fileInput.current?.click()}>
            <Camera size={16} /> {photo ? 'Choose a different photo' : 'Choose a photo'}
          </button>
          <ErrorNote error={photoError} />
        </>
      )}
      {!isPhoto && <div className="row" style={{ gap: 8 }}>
        <Field label={template.versus ? 'Team' : 'Starring'}>
          <select value={team.id} onChange={(e) => choose(templateId, { team: league.teams.find((t) => t.id === Number(e.target.value))!, rival })}>
            {league.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        {template.versus && (
          <Field label="Versus">
            <select value={rival.id} onChange={(e) => choose(templateId, { team, rival: league.teams.find((t) => t.id === Number(e.target.value))! })}>
              {league.teams
                .filter((t) => t.id !== team.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
      </div>}
      <Field label="Top text">
        <input value={top} maxLength={90} onChange={(e) => setTop(e.target.value)} />
      </Field>
      <Field label="Bottom text">
        <input value={bottom} maxLength={90} onChange={(e) => setBottom(e.target.value)} />
      </Field>
      <div className="row" style={{ gap: 8 }}>
        {!isPhoto && <button
          type="button"
          className="btn btn-ghost"
          aria-label="Someone else"
          onClick={() => {
            const others = league.teams.filter((t) => t.id !== team.id);
            const next = others[Math.floor(Math.random() * others.length)] ?? team;
            choose(templateId, { team: next, rival: next.id === rival.id ? team : rival });
          }}
        >
          <Shuffle size={16} /> Someone else
        </button>}
        <button type="button" className="btn btn-primary grow" disabled={action.busy} onClick={() => void send()}>
          <Send size={16} /> {action.busy ? 'Sending…' : 'Send to chat'}
        </button>
      </div>
      <ErrorNote error={action.error} />
    </div>
  );
}
