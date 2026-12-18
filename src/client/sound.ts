/**
 * Sound effects, made on the fly with the Web Audio API (no audio files to download).
 *
 * Browsers only allow sound after the person has touched the page, so the audio engine is
 * started on the first tap (see unlockSoundOnFirstTouch). On iPhone the ring/silent switch mutes
 * web sounds unless "Play on silent" is turned on.
 */
import { useSyncExternalStore } from 'react';

const ON_KEY = 'monalisa:sound';
const SILENT_KEY = 'monalisa:sound-silent';
const CHANGED = 'monalisa:sound-changed';

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Not remembered; harmless.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export const soundOn = () => readFlag(ON_KEY, true);
export const playOnSilent = () => readFlag(SILENT_KEY, false);

export function setSoundOn(on: boolean) {
  writeFlag(ON_KEY, on);
  if (on) {
    applyAudioSession();
    sounds.toggle();
  }
}

export function setPlayOnSilent(on: boolean) {
  writeFlag(SILENT_KEY, on);
  applyAudioSession();
  if (soundOn()) sounds.toggle();
}

function subscribe(cb: () => void) {
  window.addEventListener(CHANGED, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(CHANGED, cb);
    window.removeEventListener('storage', cb);
  };
}

export function useSoundSettings() {
  const on = useSyncExternalStore(subscribe, soundOn);
  const silent = useSyncExternalStore(subscribe, playOnSilent);
  return { on, silent };
}

// ------------------------------------------------------------------ engine

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

/** Safari 16.4+: 'playback' keeps playing with the silent switch on; 'auto' follows it. */
function applyAudioSession() {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) {
    try {
      session.type = playOnSilent() ? 'playback' : 'auto';
    } catch {
      // Older Safari: ignore.
    }
  }
}

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    applyAudioSession();
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.55;
    // A gentle limiter so stacked sounds never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return { ctx, out: master! };
}

/** Start audio on the first touch or key press (browsers require a gesture). */
export function unlockSoundOnFirstTouch() {
  const unlock = () => {
    const a = audio();
    if (a) {
      // A silent blip fully wakes iOS audio.
      const g = a.ctx.createGain();
      g.gain.value = 0;
      const o = a.ctx.createOscillator();
      o.connect(g).connect(a.out);
      o.start();
      o.stop(a.ctx.currentTime + 0.01);
    }
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { passive: true });
  // iOS suspends audio when the app goes to the background; wake it when it comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ctx?.state === 'suspended') void ctx.resume().catch(() => {});
  });
}

interface Tone {
  freq: number;
  /** Seconds after now. */
  at?: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  /** Glide to this frequency over the note. */
  to?: number;
  attack?: number;
  /** Low-pass cutoff (Hz), for warmer brass-like notes. */
  cutoff?: number;
  detune?: number;
}

function tone(a: { ctx: AudioContext; out: GainNode }, t: Tone) {
  const start = a.ctx.currentTime + (t.at ?? 0);
  const end = start + t.dur;
  const osc = a.ctx.createOscillator();
  osc.type = t.type ?? 'sine';
  osc.frequency.setValueAtTime(t.freq, start);
  if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, end);
  if (t.detune) osc.detune.value = t.detune;
  const g = a.ctx.createGain();
  const peak = t.gain ?? 0.3;
  const attack = t.attack ?? 0.008;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  let node: AudioNode = osc.connect(g);
  if (t.cutoff) {
    const f = a.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = t.cutoff;
    node = node.connect(f);
  }
  node.connect(a.out);
  osc.start(start);
  osc.stop(end + 0.05);
}

/** A short burst of filtered noise: clicks, thumps and whooshes. */
function noise(a: { ctx: AudioContext; out: GainNode }, opts: { at?: number; dur: number; freq: number; q?: number; gain?: number; type?: BiquadFilterType }) {
  const start = a.ctx.currentTime + (opts.at ?? 0);
  const length = Math.max(1, Math.floor(a.ctx.sampleRate * opts.dur));
  const buffer = a.ctx.createBuffer(1, length, a.ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const src = a.ctx.createBufferSource();
  src.buffer = buffer;
  const f = a.ctx.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.value = opts.freq;
  f.Q.value = opts.q ?? 1;
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(opts.gain ?? 0.4, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + opts.dur);
  src.connect(f).connect(g).connect(a.out);
  src.start(start);
}

const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, C4: 261.63, E4: 329.63, G4: 392 };

/** Play a sound if sounds are on (and the page is in front). */
function play(fn: (a: { ctx: AudioContext; out: GainNode }) => void, opts: { evenHidden?: boolean } = {}) {
  if (!soundOn()) return;
  if (!opts.evenHidden && document.visibilityState !== 'visible') return;
  const a = audio();
  if (!a) return;
  try {
    fn(a);
  } catch {
    // A sound failing must never break the app.
  }
}

export const sounds = {
  /** Clock tick in the last seconds: a woodblock "tok", sharper in the final three. */
  tick(urgent = false) {
    play((a) => {
      noise(a, { dur: 0.05, freq: urgent ? 2600 : 1900, q: 8, gain: urgent ? 0.9 : 0.6 });
      tone(a, { freq: urgent ? 1400 : 1000, dur: 0.07, type: 'triangle', gain: urgent ? 0.28 : 0.18 });
    });
  },

  /** Time's up: a shot-clock horn. */
  buzzer() {
    play((a) => {
      for (const [f, d] of [
        [196, 0],
        [201, 7],
        [392, -5],
      ] as const) {
        tone(a, { freq: f, dur: 0.95, type: 'sawtooth', gain: 0.16, attack: 0.02, cutoff: 1800, detune: d });
      }
      tone(a, { freq: 98, dur: 0.95, type: 'square', gain: 0.1, attack: 0.02, cutoff: 600 });
    });
  },

  /** Someone made a pick: a card slapped on the board and a bright two-note chime. */
  pick() {
    play((a) => {
      noise(a, { dur: 0.12, freq: 180, q: 0.8, gain: 0.7, type: 'lowpass' });
      tone(a, { freq: 120, to: 60, dur: 0.18, type: 'sine', gain: 0.35 });
      tone(a, { freq: N.G5, at: 0.05, dur: 0.35, type: 'triangle', gain: 0.22 });
      tone(a, { freq: N.D6, at: 0.13, dur: 0.5, type: 'triangle', gain: 0.22 });
    });
  },

  /** You drafted (or added) a player: the slap plus a rising sparkle. */
  myPick() {
    play((a) => {
      noise(a, { dur: 0.14, freq: 200, q: 0.8, gain: 0.8, type: 'lowpass' });
      tone(a, { freq: 130, to: 65, dur: 0.2, type: 'sine', gain: 0.4 });
      [N.C6, N.E6, N.G6].forEach((f, i) => tone(a, { freq: f, at: 0.06 + i * 0.08, dur: 0.45, type: 'triangle', gain: 0.2 }));
      tone(a, { freq: N.C6 * 2, at: 0.32, dur: 0.6, type: 'sine', gain: 0.08 });
    });
  },

  /** You're on the clock: a two-tone call to attention, played twice. */
  onClock() {
    play(
      (a) => {
        for (const rep of [0, 0.42]) {
          tone(a, { freq: N.E5, at: rep, dur: 0.16, type: 'square', gain: 0.12, cutoff: 3000 });
          tone(a, { freq: N.A5, at: rep + 0.16, dur: 0.24, type: 'square', gain: 0.12, cutoff: 3000 });
        }
        tone(a, { freq: N.E6, at: 0.85, dur: 0.5, type: 'sine', gain: 0.18 });
      },
      { evenHidden: true },
    );
  },

  /** Draft (or something big) begins: a short brass fanfare. */
  fanfare() {
    play((a) => {
      const notes = [
        [N.G4, 0, 0.14],
        [N.C5, 0.14, 0.14],
        [N.E5, 0.28, 0.14],
        [N.G5, 0.42, 0.55],
      ] as const;
      for (const [f, at, dur] of notes) {
        tone(a, { freq: f, at, dur, type: 'sawtooth', gain: 0.13, attack: 0.02, cutoff: 2400 });
        tone(a, { freq: f / 2, at, dur, type: 'triangle', gain: 0.12, attack: 0.02 });
      }
    });
  },

  /** The draft is done (or a season-sized moment): fanfare into a big chord with a cymbal. */
  finale() {
    play((a) => {
      const run = [N.C5, N.E5, N.G5, N.C6];
      run.forEach((f, i) => tone(a, { freq: f, at: i * 0.11, dur: 0.16, type: 'sawtooth', gain: 0.12, cutoff: 2600 }));
      for (const f of [N.C5, N.E5, N.G5, N.C6, N.E6]) tone(a, { freq: f, at: 0.46, dur: 1.4, type: 'triangle', gain: 0.1, attack: 0.03 });
      tone(a, { freq: N.C4, at: 0.46, dur: 1.4, type: 'sawtooth', gain: 0.08, cutoff: 900 });
      noise(a, { at: 0.46, dur: 1.2, freq: 7000, q: 0.5, gain: 0.25, type: 'highpass' });
    });
  },

  /** A new chat message from someone else: a soft bubble pop. */
  message() {
    play((a) => {
      tone(a, { freq: 900, to: 1500, dur: 0.09, type: 'sine', gain: 0.22 });
      tone(a, { freq: 1500, at: 0.07, dur: 0.12, type: 'sine', gain: 0.1 });
    });
  },

  /** Sent or saved: a quick soft confirmation. */
  confirm() {
    play((a) => {
      tone(a, { freq: N.A5, dur: 0.09, type: 'triangle', gain: 0.16 });
      tone(a, { freq: N.E6, at: 0.07, dur: 0.18, type: 'triangle', gain: 0.16 });
    });
  },

  /** Your team scored on game day: a bright arcade "points" run. */
  score() {
    play((a) => {
      [N.C6, N.E6, N.G6, N.C6 * 2].forEach((f, i) => tone(a, { freq: f, at: i * 0.055, dur: 0.12, type: 'square', gain: 0.07, cutoff: 5000 }));
      tone(a, { freq: N.G6, at: 0.24, dur: 0.4, type: 'sine', gain: 0.12 });
    });
  },

  /** Removed, dropped or undone: a soft descending "whoop". */
  drop() {
    play((a) => {
      tone(a, { freq: 520, to: 200, dur: 0.22, type: 'triangle', gain: 0.2 });
    });
  },

  /** Paused: two low notes. */
  pause() {
    play((a) => {
      tone(a, { freq: N.E4, dur: 0.18, type: 'triangle', gain: 0.2 });
      tone(a, { freq: N.C4, at: 0.16, dur: 0.3, type: 'triangle', gain: 0.2 });
    });
  },

  /** Played when sounds are turned on, so you know it works. */
  toggle() {
    play((a) => {
      tone(a, { freq: N.C5, dur: 0.12, type: 'triangle', gain: 0.2 });
      tone(a, { freq: N.G5, at: 0.1, dur: 0.2, type: 'triangle', gain: 0.2 });
    });
  },
};
