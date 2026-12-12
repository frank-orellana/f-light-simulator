// The game's sound, synthesised with Web Audio (no sound files yet): the motor or engine's
// tone, the wind, a crash and the stall warning. What to play comes from core sound.ts.
// Browsers only start audio after the player touches or types, so it starts on the first one.

import type { SoundLevels } from '@f-light/core/sound';

/** How fast the sound follows the aircraft, s: smooth, but no lag to notice. */
const FOLLOW = 0.06;
/** Loudness of each part at full level, before the player's volume. */
const MIX = { engine: 0.22, wind: 0.35, stall: 0.12, crash: 0.6 };
/** The stall warning beeps: on for BEEP of every BEEP_EVERY seconds, at STALL_HZ. */
const BEEP = 0.12, BEEP_EVERY = 0.3, STALL_HZ = 1100;
/** Drones' small motors whine high: softer and duller than a propeller. */
const DRONE = { gain: 0.55, filter: 2, maxFilter: 2200 };
/** Quiet for this long, the audio is suspended to save battery, s. */
const IDLE = 2;

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  engine: { saw: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  wind: { filter: BiquadFilterNode; gain: GainNode };
  stall: GainNode;
  noise: AudioBuffer;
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

  // Stall warning: a beeping tone.
  const horn = ctx.createOscillator();
  horn.frequency.value = STALL_HZ;
  const stall = ctx.createGain();
  stall.gain.value = 0;
  horn.connect(stall).connect(master);
  horn.start();

  return { ctx, master, engine: { saw, sub, filter, gain: engineGain }, wind: { filter: windFilter, gain: windGain }, stall, noise };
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

export function createSound() {
  let graph: Graph | undefined;
  let wanted = false; // the player has touched or typed: audio may start
  let quietFor = 0, beepClock = 0, wasCrashed = false;

  const unlock = () => {
    wanted = true;
    void graph?.ctx.resume();
  };
  for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, unlock, { capture: true });

  const set = (param: AudioParam, value: number, ctx: AudioContext) => param.setTargetAtTime(value, ctx.currentTime, FOLLOW);

  return {
    /**
     * Each frame: levels while flying (null when paused or not flying), the stall warning,
     * crashed, the player's volume (0 is off), the frame's seconds, and whether it is a drone.
     */
    update(levels: SoundLevels | null, stall: boolean, crashed: boolean, volume: number, dt: number, drone = false) {
      const audible = !!levels && volume > 0;
      quietFor = audible ? 0 : quietFor + dt;
      if (!wanted || (!graph && !audible)) return;
      graph ??= build();
      const { ctx } = graph;
      if (quietFor > IDLE) {
        if (ctx.state === 'running') void ctx.suspend();
        return;
      }
      if (ctx.state === 'suspended') void ctx.resume();
      set(graph.master.gain, volume, ctx);
      const l = levels ?? { engineHz: 0, engine: 0, wind: 0, windHz: 300 };
      const hz = Math.max(l.engineHz, 20);
      set(graph.engine.saw.frequency, hz, ctx);
      set(graph.engine.sub.frequency, hz / 2, ctx);
      set(graph.engine.filter.frequency, drone ? Math.min(DRONE.maxFilter, 400 + hz * DRONE.filter) : 400 + hz * 4, ctx);
      set(graph.engine.gain.gain, MIX.engine * l.engine * (drone ? DRONE.gain : 1), ctx);
      set(graph.wind.filter.frequency, l.windHz, ctx);
      set(graph.wind.gain.gain, MIX.wind * l.wind, ctx);
      beepClock = stall ? (beepClock + dt) % BEEP_EVERY : 0;
      graph.stall.gain.setTargetAtTime(stall && audible && beepClock < BEEP ? MIX.stall : 0, ctx.currentTime, 0.01);
      if (crashed && !wasCrashed && audible) crash(graph, volume);
      wasCrashed = crashed;
    },
  };
}
