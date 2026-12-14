// What the on-screen instruments show, computed from the aircraft state. No rendering here.
import { rotate, type Quat } from './math.ts';
import type { AssistLevel } from './assist.ts';
import type { Units } from './settings.ts';

const DEG = 180 / Math.PI;
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Attitude in degrees. pitch: nose up is positive (-90..90). roll: right wing down is
 * positive (-180..180). heading: 0 along +z (down the runway), 90 along +x (0..360).
 */
export function attitude(orientation: Quat) {
  const forward = rotate(orientation, [0, 0, 1]);
  const right = rotate(orientation, [1, 0, 0]);
  const up = rotate(orientation, [0, 1, 0]);
  const pitch = Math.asin(clamp1(forward[1])) * DEG;
  const roll = Math.atan2(-right[1], up[1]) * DEG;
  // Straight up or down the nose gives no heading; the belly then points along it.
  const along = Math.hypot(forward[0], forward[2]) > 1e-3 ? forward : [-up[0], 0, -up[2]];
  const heading = (Math.atan2(along[0], along[2]) * DEG + 360) % 360;
  return { pitch, roll, heading };
}

/** Height, distance and speed in the player's units, with the unit's symbol. */
export function inUnits(units: Units) {
  const feet = units !== 'metric';
  const speed = { metric: { factor: 3.6, unit: 'km/h' }, imperial: { factor: 2.23694, unit: 'mph' }, knots: { factor: 1.94384, unit: 'kt' } }[units];
  const length = (m: number) => ({ value: feet ? m * 3.28084 : m, unit: feet ? 'ft' : 'm' });
  return {
    height: length,
    distance: length,
    speed: (mps: number) => ({ value: mps * speed.factor, unit: speed.unit }),
  };
}

/**
 * The drone OSD's artificial horizon, as Betaflight's: degrees, limited to its defaults
 * (osd_ah_max_pit 20, osd_ah_max_rol 40), beyond which the line stops moving.
 */
export const HORIZON_MAX = { pitch: 20, roll: 40 } as const;
export function droneHorizon(orientation: Quat) {
  const { pitch, roll } = attitude(orientation);
  const limit = (v: number, max: number) => Math.max(-max, Math.min(max, v));
  return { pitch: limit(pitch, HORIZON_MAX.pitch), roll: limit(roll, HORIZON_MAX.roll) };
}

/** The flight mode as Betaflight's OSD names it, for each assist level (assist.ts). */
export const BETAFLIGHT_MODES: Record<AssistLevel, string> = { easy: 'ANGL', trainer: 'ANGL', sport: 'HOR', acro: 'ACRO' };

/** A timer as Betaflight shows it: minutes and seconds, "MM:SS" (minutes go past 99). */
export function osdClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
