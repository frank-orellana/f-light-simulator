// How the player has set up each aircraft, as on the bench at the field: for now the FPV
// camera's angle. Saved in the profile per aircraft; every stored value is checked on load.
import type { AirplaneLook } from './aircraft.ts';

export interface AircraftSetup {
  /** How far the FPV camera tilts up, degrees. Missing: the aircraft's own. */
  cameraTilt?: number;
}

/** Steepest FPV camera angle, degrees: racers fly up to about 50. */
export const CAMERA_TILT_MAX = 60;
const DEG = Math.PI / 180;

/** The FPV camera's angle this setup gives, degrees; undefined for aircraft without one. */
export function cameraTilt(look: AirplaneLook, setup?: AircraftSetup) {
  const fpv = look.cockpit.fpv;
  if (!fpv) return undefined;
  return setup?.cameraTilt ?? Math.round(fpv.tilt / DEG);
}

/** Whether the aircraft has anything to set up. */
export const hasSetup = (look: AirplaneLook) => cameraTilt(look) !== undefined;

/** The aircraft's look with the setup applied. */
export function withSetup(look: AirplaneLook, setup?: AircraftSetup): AirplaneLook {
  const fpv = look.cockpit.fpv;
  if (!fpv || setup?.cameraTilt === undefined) return look;
  return { ...look, cockpit: { ...look.cockpit, fpv: { ...fpv, tilt: setup.cameraTilt * DEG } } };
}

/** Keeps the valid setups of a stored profile; drops the rest. */
export function normalizeSetups(saved: unknown): Record<string, AircraftSetup> {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
  const out: Record<string, AircraftSetup> = {};
  for (const [id, s] of Object.entries(saved)) {
    const tilt = (s as AircraftSetup | null)?.cameraTilt;
    if (typeof tilt === 'number' && Number.isFinite(tilt)) out[id] = { cameraTilt: Math.min(CAMERA_TILT_MAX, Math.max(0, tilt)) };
  }
  return out;
}
