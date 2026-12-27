// The game's sound, synthesised with Web Audio (no sound files yet): the motor or engine's
// tone, the wind, the wheels rolling, a wing's buffet, a rotor's blade slap, a crash, the stall
// warning, short cues for races (gates,
// laps, countdown), the flap motor and a soft tick in the menus. What to play comes from core sound.ts.
// Browsers only start audio after the player touches or types, so it starts on the first one.

import { desktop } from '../platform/desktop';
import { reportAsyncError } from '../platform/errors';
import type { SoundLevels } from '@f-light/core/sound';

/** How fast the sound follows the aircraft, s: smooth, but no lag to notice. */
const FOLLOW = 0.06;
/** Loudness of each part at full level, before the player's volume. */
const MIX = { engine: 0.22, wind: 0.35, roll: 0.3, buffet: 0.5, slap: 0.35, stall: 0.12, crash: 0.6 };
/** The stall warning beeps: on for BEEP of every BEEP_EVERY seconds, at STALL_HZ. */
const BEEP = 0.12, BEEP_EVERY = 0.3, STALL_HZ = 1100;
/** Drones' small motors whine high: softer and duller than a propeller. */
const DRONE = { gain: 0.55, filter: 2, maxFilter: 2200 };
/** A piston engine: a square wave's hollow buzz, darker, with more of the octave below. */
const PISTON = { filter: 1.5, sub: 0.8 };
/** Wheels rolling: low noise, a little brighter as it speeds up, Hz. */
const ROLL_HZ = { from: 90, to: 260 };
/** Buffet: a low rumble shaking at BUFFET.shake Hz. Blade slap: a thump of noise on each blade pass. */
const BUFFET = { hz: 70, shake: 9 };
const SLAP = { hz: 300, q: 1.5 };
/** Quiet for this long, the audio is suspended to save battery, s. */
const IDLE = 2;
/** Audio that does not play yet is asked to again after this long, ms. */
const ASK_EVERY = 250;

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  engine: { saw: OscillatorNode; sub: OscillatorNode; subGain: GainNode; filter: BiquadFilterNode; gain: GainNode };
  wind: { filter: BiquadFilterNode; gain: GainNode };
  roll: { filter: BiquadFilterNode; gain: GainNode };
  buffet: Pulsed;
  slap: Pulsed;
  stall: GainNode;
  noise: AudioBuffer;
}

/**
 * Noise through a filter, its loudness pulsed by an oscillator (a square at rate Hz): depth sets
 * how loud the pulses are (0 is silent).
 */
interface Pulsed { rate: OscillatorNode; depth: GainNode }

function pulsedNoise(ctx: AudioContext, noise: AudioBuffer, out: AudioNode, type: BiquadFilterType, hz: number, rate: number, offset: number, q = 1): Pulsed {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.value = 0; // the pulses alone open it
  source.connect(filter).connect(gain).connect(out);
  const pulse = ctx.createOscillator();
  pulse.type = 'square';
  pulse.frequency.value = rate;
  const unipolar = ctx.createWaveShaper();
  unipolar.curve = new Float32Array([0, 1]); // the square's -1..1 as 0..1: off, then on
  const depth = ctx.createGain();
  depth.gain.value = 0;
  pulse.connect(unipolar).connect(depth).connect(gain.gain);
  source.start(0, offset);
  pulse.start();
  return { rate: pulse, depth };
}

function build(): Graph {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.connect(ctx.destination);

  // Motor: a sawtooth at the blade-passing tone and a square an octave below, softened.
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  filter.connect(engineGain).connect(master);
  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.connect(filter);
  const sub = ctx.createOscillator();
  sub.type = 'square';
  const subGain = ctx.createGain();
  subGain.gain.value = 0.4;
  sub.connect(subGain).connect(filter);
  saw.start();
  sub.start();

  // Wind: looping white noise through a band-pass that rises with airspeed.
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const windSource = ctx.createBufferSource();
  windSource.buffer = noise;
  windSource.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.Q.value = 0.7;
  const windGain = ctx.createGain();
  windGain.gain.value = 0;
  windSource.connect(windFilter).connect(windGain).connect(master);
  windSource.start();

  // Wheels rolling: the same noise, low-passed to a rumble.
  const rollSource = ctx.createBufferSource();
  rollSource.buffer = noise;
  rollSource.loop = true;
  const rollFilter = ctx.createBiquadFilter();
  rollFilter.type = 'lowpass';
  rollFilter.frequency.value = ROLL_HZ.from;
  const rollGain = ctx.createGain();
  rollGain.gain.value = 0;
  rollSource.connect(rollFilter).connect(rollGain).connect(master);
  rollSource.start(0, 0.7); // from another point in the loop than the wind, so they don't match

  // A wing's buffet and a rotor's blade slap: the noise in pulses.
  const buffet = pulsedNoise(ctx, noise, master, 'lowpass', BUFFET.hz, BUFFET.shake, 1.1);
  const slap = pulsedNoise(ctx, noise, master, 'bandpass', SLAP.hz, 20, 1.5, SLAP.q);

  // Stall warning: a beeping tone.
  const horn = ctx.createOscillator();
  horn.frequency.value = STALL_HZ;
  const stall = ctx.createGain();
  stall.gain.value = 0;
  horn.connect(stall).connect(master);
  horn.start();

  return {
    ctx, master, engine: { saw, sub, subGain, filter, gain: engineGain },
    wind: { filter: windFilter, gain: windGain }, roll: { filter: rollFilter, gain: rollGain }, buffet, slap, stall, noise,
  };
}

/** A thud of noise, fading out: the aircraft hit the ground. */
function crash(g: Graph, volume: number) {
  const source = g.ctx.createBufferSource();
  source.buffer = g.noise;
  const filter = g.ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  const gain = g.ctx.createGain();
  const now = g.ctx.currentTime;
  gain.gain.setValueAtTime(MIX.crash * volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
  source.connect(filter).connect(gain).connect(g.ctx.destination);
  source.start(now);
  source.stop(now + 1);
}

/** Short sounds for game events: notes (Hz) played one after another, each this long. */
export type Cue = 'gate' | 'missed' | 'lap' | 'best' | 'finish' | 'count' | 'go' | 'tick' | 'flaps';
const CUES: Record<Cue, { notes: number[]; note: number; wave: OscillatorType; level: number }> = {
  gate: { notes: [1320, 1760], note: 0.06, wave: 'triangle', level: 0.32 },
  missed: { notes: [330, 247], note: 0.14, wave: 'square', level: 0.16 },
  lap: { notes: [988, 1319, 1760], note: 0.08, wave: 'triangle', level: 0.34 },
  best: { notes: [1047, 1319, 1568, 2093], note: 0.09, wave: 'triangle', level: 0.36 },
  finish: { notes: [784, 1047, 1319, 1568, 2093], note: 0.11, wave: 'triangle', level: 0.38 },
  count: { notes: [660], note: 0.16, wave: 'sine', level: 0.3 },
  go: { notes: [1320], note: 0.4, wave: 'sine', level: 0.34 },
  tick: { notes: [1760], note: 0.025, wave: 'sine', level: 0.1 }, // a menu button pressed
  flaps: { notes: [150, 160, 170, 175], note: 0.12, wave: 'sawtooth', level: 0.05 }, // the flap motor's whine, a notch moved
};

function playCue(g: Graph, cue: Cue, volume: number) {
  const { notes, note, wave, level } = CUES[cue];
  const start = g.ctx.currentTime + 0.005;
  notes.forEach((hz, i) => {
    const osc = g.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = hz;
    const gain = g.ctx.createGain();
    const t = start + i * note;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level * volume, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + note * 1.6);
    osc.connect(gain).connect(g.ctx.destination);
    osc.start(t);
    osc.stop(t + note * 1.7);
  });
}

const SILENT: SoundLevels = { engineHz: 0, engine: 0, wind: 0, windHz: 300, piston: false, roll: 0, buffet: 0, slap: 0 };

export function createSound() {
  let graph: Graph | undefined;
  let unavailable = false;
  let disposed = false;
  // Electron lifts the autoplay gesture gate (apps/desktop/main.cjs); browsers wait for a touch, click or key.
  let wanted = !!desktop();
  let quietFor = 0, beepClock = 0, wasCrashed = false;

  const ensureGraph = (): Graph | undefined => {
    if (disposed || unavailable) return undefined;
    if (!graph) {
      try {
        graph = build();
      } catch {
        unavailable = true;
        return undefined;
      }
    }
    return graph;
  };
  const resume = (ctx: AudioContext) => { void ctx.resume().catch(() => {}); };
  let asked = -Infinity;
  /** Has it play again, also after a call or Siri took the audio (Safari's 'interrupted'), which refuses until they are done: asked again now and then. */
  const wake = (ctx: AudioContext) => {
    if (ctx.state === 'running' || performance.now() - asked < ASK_EVERY) return;
    asked = performance.now();
    resume(ctx);
  };
  const suspend = (ctx: AudioContext) => { void ctx.suspend().catch(() => {}); };

  // Android can pause the activity without changing WebView page visibility.
  let paused = false;
  const inactive = () => paused || document.hidden;
  const capHandles: Array<{ remove(): Promise<void> }> = [];
  if (import.meta.env.MODE === 'android') {
    void import('@capacitor/app').then(({ App }) => {
      if (disposed) return;
      App.addListener('pause', () => {
        paused = true;
        if (graph) suspend(graph.ctx);
      }).then((h) => { if (disposed) void h.remove().catch(() => {}); else capHandles.push(h); }).catch(reportAsyncError);
      App.addListener('resume', () => { paused = false; })
        .then((h) => { if (disposed) void h.remove().catch(() => {}); else capHandles.push(h); }).catch(reportAsyncError);
    }).catch(() => {});
  }

  const unlock = () => {
    wanted = true;
    if (!inactive() && graph) resume(graph.ctx);
  };
  for (const type of ['pointerdown', 'keydown', 'click'] as const) addEventListener(type, unlock, { capture: true });
  // Another tab or the screen off: no frames come to quiet the sound, so it stops here; the next frame resumes it.
  const onVisibility = () => { if (document.hidden && graph) suspend(graph.ctx); };
  document.addEventListener('visibilitychange', onVisibility);

  const set = (param: AudioParam, value: number, ctx: AudioContext) => param.setTargetAtTime(value, ctx.currentTime, FOLLOW);

  return {
    /** True in browsers until the player touches, clicks or presses a key (gamepad buttons do not unlock Web Audio). */
    needsGesture: () => !wanted && !unavailable,
    /** A short cue for a game event (a gate passed, a lap, the countdown), at the player's volume. */
    play(cue: Cue, volume: number) {
      if (!wanted || volume <= 0 || inactive()) return;
      const g = ensureGraph();
      if (!g) return;
      quietFor = 0;
      wake(g.ctx);
      playCue(g, cue, volume);
    },
    /**
     * Each frame: levels while flying (null when paused or not flying), the stall warning,
     * crashed, the player's volume (0 is off), the frame's seconds, and whether it is a drone.
     */
    update(levels: SoundLevels | null, stall: boolean, crashed: boolean, volume: number, dt: number, drone = false) {
      const audible = !!levels && volume > 0;
      quietFor = audible ? 0 : quietFor + dt;
      if (!wanted || (!graph && !audible) || inactive()) return;
      const g = ensureGraph();
      if (!g) return;
      const { ctx } = g;
      if (quietFor > IDLE) {
        if (ctx.state === 'running') suspend(ctx);
        return;
      }
      wake(ctx);
      set(g.master.gain, volume, ctx);
      const l = levels ?? SILENT;
      const hz = Math.max(l.engineHz, 20);
      const wave: OscillatorType = l.piston ? 'square' : 'sawtooth';
      if (g.engine.saw.type !== wave) g.engine.saw.type = wave;
      set(g.engine.saw.frequency, hz, ctx);
      set(g.engine.sub.frequency, hz / 2, ctx);
      set(g.engine.subGain.gain, l.piston ? PISTON.sub : 0.4, ctx);
      set(g.engine.filter.frequency, drone ? Math.min(DRONE.maxFilter, 400 + hz * DRONE.filter)
        : l.piston ? 250 + hz * PISTON.filter : 400 + hz * 4, ctx);
      set(g.engine.gain.gain, MIX.engine * l.engine * (drone ? DRONE.gain : 1), ctx);
      set(g.wind.filter.frequency, l.windHz, ctx);
      set(g.wind.gain.gain, MIX.wind * l.wind, ctx);
      const roll = drone ? 0 : l.roll; // a drone has no wheels
      set(g.roll.filter.frequency, ROLL_HZ.from + (ROLL_HZ.to - ROLL_HZ.from) * roll, ctx);
      set(g.roll.gain.gain, MIX.roll * roll, ctx);
      set(g.buffet.depth.gain, MIX.buffet * l.buffet, ctx);
      set(g.slap.rate.frequency, hz, ctx); // a thump on each blade pass
      set(g.slap.depth.gain, MIX.slap * l.slap, ctx);
      beepClock = stall ? (beepClock + dt) % BEEP_EVERY : 0;
      g.stall.gain.setTargetAtTime(stall && audible && beepClock < BEEP ? MIX.stall : 0, ctx.currentTime, 0.01);
      if (crashed && !wasCrashed && audible) crash(g, volume);
      wasCrashed = crashed;
    },
    dispose() {
      disposed = true;
      for (const type of ['pointerdown', 'keydown', 'click'] as const) removeEventListener(type, unlock, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      for (const h of capHandles.splice(0)) void h.remove().catch(() => {});
      graph?.ctx.close().catch(() => {});
      graph = undefined;
    },
  };
}
