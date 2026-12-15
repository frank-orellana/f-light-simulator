// What the aircraft sounds like, as numbers the web app's synthesiser plays (web/src/audio):
// the motor or engine's tone, the wind, the wheels rolling, the stall warning, a wing's buffet
// before the stall, a rotor's blade slap. No audio API here.

import type { AircraftState } from './flightModel.ts';

export const DEFAULT_SOUND_VOLUME = 0.6;

/** A stored volume, 0 (off) to 1; anything else is the default. */
export const normalizeVolume = (v: unknown) =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_SOUND_VOLUME);

export interface SoundLevels {
  /** The motor's or engine's tone: its propeller's (rotor's) blade-passing frequency, Hz. */
  engineHz: number;
  /** How loud the motor is, 0..1. */
  engine: number;
  /** How loud the wind is, 0..1, and its centre frequency, Hz: both rise with airspeed. */
  wind: number;
  windHz: number;
  /** A piston engine (its own rougher tone), not an electric motor or a rotor. */
  piston: boolean;
  /** The wheels rolling on the ground, 0..1: louder with ground speed. */
  roll: number;
  /** A wing shaking just before it stalls, 0..1: from BUFFET_FROM of the stall angle, full at the stall. */
  buffet: number;
  /** A rotor's blade slap, 0..1: descending at a moderate forward speed, its blades hitting their own tip vortices. */
  slap: number;
}

const BLADES = 2;
/** The engine is at full loudness from this tone up, Hz (a prop at 12,000 rpm). */
const LOUD_HZ = 400;
/** A helicopter's main rotor at 100 %: its blade-passing frequency, Hz. */
const ROTOR_HZ = 90;
/** The wind is at full loudness from this airspeed up, m/s. */
const LOUD_WIND = 45;
/** Rolling on the ground: silent below ROLL_START, full loudness from LOUD_ROLL up, m/s. */
const ROLL_START = 0.5, LOUD_ROLL = 25;

/** The buffet starts at this share of the stall angle (the stall warning comes on at 0.85). */
export const BUFFET_FROM = 0.9;
/** Blade slap: from this sink rate (m/s), full at SLAP_FULL_SINK; forward speed in SLAP_SPEED (m/s). */
const SLAP_SINK = 1, SLAP_FULL_SINK = 4, SLAP_SPEED = { from: 5, full: 12, to: 35 };

const share = (v: number, from: number, to: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));
/** A wing's buffet, 0..1 (SoundLevels.buffet): heard, and felt in the cockpit view's shake. */
export const buffetOf = (s: AircraftState) => !s.crashed && !s.onGround && s.stall !== undefined ? share(s.stall, BUFFET_FROM, 1) : 0;

/** The sound of an aircraft's state: quiet once crashed, a helicopter by its rotor. */
export function soundLevels(s: AircraftState): SoundLevels {
  const speed = Math.hypot(s.velocity[0], s.velocity[1], s.velocity[2]);
  const wind = s.crashed ? 0 : Math.min(1, speed / LOUD_WIND) ** 2;
  const windHz = 250 + Math.min(speed, 80) * 25;
  if (s.crashed) return { engineHz: 0, engine: 0, wind, windHz, piston: false, roll: 0, buffet: 0, slap: 0 };
  const buffet = buffetOf(s);
  if (s.rotor) {
    // Shares of 100 %: the rotor sets the tone, the engine how hard it works. Skids don't roll.
    const engineHz = ROTOR_HZ * s.rotor.rpm;
    const forward = Math.hypot(s.velocity[0], s.velocity[2]);
    const atSpeed = Math.min(share(forward, SLAP_SPEED.from, SLAP_SPEED.full), 1 - share(forward, SLAP_SPEED.full, SLAP_SPEED.to));
    const slap = s.onGround || s.rotor.rpm < 0.5 ? 0 : share(-s.velocity[1], SLAP_SINK, SLAP_FULL_SINK) * atSpeed;
    return { engineHz, engine: engineHz > 5 ? Math.min(1, 0.3 + 0.7 * s.rotor.engine) : 0, wind, windHz, piston: false, roll: 0, buffet, slap };
  }
  const engineHz = ((s.power?.rpm ?? 0) / 60) * BLADES;
  // Silent below a few Hz (stopped); then louder with speed, never quieter than a quarter.
  const engine = engineHz > 5 ? 0.25 + 0.75 * Math.min(1, engineHz / LOUD_HZ) : 0;
  // An engine has no battery: its volts are 0 (PowerState) while it turns.
  const piston = !!s.power && s.power.volts === 0;
  const roll = s.onGround ? Math.min(1, Math.max(0, (speed - ROLL_START) / (LOUD_ROLL - ROLL_START))) : 0;
  return { engineHz, engine, wind, windHz, piston, roll, buffet, slap: 0 };
}
