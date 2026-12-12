// What the aircraft sounds like, as numbers the web app's synthesiser plays (web/src/audio):
// the motor or engine's tone, the wind, the stall warning. No audio API here.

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
}

const BLADES = 2;
/** The engine is at full loudness from this tone up, Hz (a prop at 12,000 rpm). */
const LOUD_HZ = 400;
/** A helicopter's main rotor at 100 %: its blade-passing frequency, Hz. */
const ROTOR_HZ = 90;
/** The wind is at full loudness from this airspeed up, m/s. */
const LOUD_WIND = 45;

/** The sound of an aircraft's state: quiet once crashed, a helicopter by its rotor. */
export function soundLevels(s: AircraftState): SoundLevels {
  const speed = Math.hypot(s.velocity[0], s.velocity[1], s.velocity[2]);
  const wind = s.crashed ? 0 : Math.min(1, speed / LOUD_WIND) ** 2;
  const windHz = 250 + Math.min(speed, 80) * 25;
  if (s.crashed) return { engineHz: 0, engine: 0, wind, windHz };
  if (s.rotor) {
    // Shares of 100 %: the rotor sets the tone, the engine how hard it works.
    const engineHz = ROTOR_HZ * s.rotor.rpm;
    return { engineHz, engine: engineHz > 5 ? Math.min(1, 0.3 + 0.7 * s.rotor.engine) : 0, wind, windHz };
  }
  const engineHz = ((s.power?.rpm ?? 0) / 60) * BLADES;
  // Silent below a few Hz (stopped); then louder with speed, never quieter than a quarter.
  const engine = engineHz > 5 ? 0.25 + 0.75 * Math.min(1, engineHz / LOUD_HZ) : 0;
  return { engineHz, engine, wind, windHz };
}
