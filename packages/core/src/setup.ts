// How the player has set up each aircraft, as on the bench at the field: the FPV camera's
// angle, and the rates: a quad's flight controller's, or an airplane's radio dual rates and
// expo. Saved in the profile per aircraft; every stored value is checked on load.
import type { AirplaneLook, FlightSpec } from './aircraft.ts';
import { ComponentAirplane } from './airplane.ts';
import type { FlightModel } from './flightModel.ts';
import { FULL_THROWS, type StickRate, type StickRates } from './input.ts';
import { BETAFLIGHT_RATES, Quadcopter, type QuadRate, type QuadRates } from './quadcopter.ts';

export interface AircraftSetup {
  /** How far the FPV camera tilts up, degrees. Missing: the aircraft's own. */
  cameraTilt?: number;
  /** A quad's rates in acro and sport. Missing: its own. */
  quadRates?: QuadRates;
  /** An airplane's dual rates and expo. Missing: full throw, no expo. */
  stickRates?: StickRates;
}

/** Steepest FPV camera angle, degrees: racers fly up to about 50. */
export const CAMERA_TILT_MAX = 60;
/** Quad rates' limits, °/s: Betaflight's (its actual rates top out near 2000). */
export const QUAD_CENTRE_MAX = 500, QUAD_RATE_MAX = 1800;
/** The least dual rate, a share of the throw: below it a control hardly moves. */
export const STICK_RATE_MIN = 0.1;
export const AXES = ['roll', 'pitch', 'yaw'] as const;
const DEG = Math.PI / 180;

/** The FPV camera's angle this setup gives, degrees; undefined for aircraft without one. */
export function cameraTilt(look: AirplaneLook, setup?: AircraftSetup) {
  const fpv = look.cockpit.fpv;
  if (!fpv) return undefined;
  return setup?.cameraTilt ?? Math.round(fpv.tilt / DEG);
}

/** The rates this setup gives: a quad's flight controller's, or an airplane's radio's. */
export function ratesOf(flight: FlightSpec, setup?: AircraftSetup):
  { model: 'quad'; rates: QuadRates } | { model: 'airplane'; rates: StickRates } {
  return flight.model === 'quad'
    ? { model: 'quad', rates: setup?.quadRates ?? flight.spec.rates ?? BETAFLIGHT_RATES }
    : { model: 'airplane', rates: setup?.stickRates ?? FULL_THROWS };
}

/** The aircraft's look with the setup applied. */
export function withSetup(look: AirplaneLook, setup?: AircraftSetup): AirplaneLook {
  const fpv = look.cockpit.fpv;
  if (!fpv || setup?.cameraTilt === undefined) return look;
  return { ...look, cockpit: { ...look.cockpit, fpv: { ...fpv, tilt: setup.cameraTilt * DEG } } };
}

/** Puts the setup's rates into a flight model, flying or not. */
export function applySetup(model: FlightModel, setup?: AircraftSetup) {
  if (model instanceof Quadcopter) model.rates = setup?.quadRates ?? model.spec.rates ?? BETAFLIGHT_RATES;
  else if (model instanceof ComponentAirplane) model.stickRates = setup?.stickRates ?? FULL_THROWS;
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Every axis checked and kept in range, or undefined if any is missing or not a number. */
function axes<T>(saved: unknown, check: (r: Record<string, unknown>) => T | undefined) {
  if (typeof saved !== 'object' || saved === null) return undefined;
  const out: Partial<Record<typeof AXES[number], T>> = {};
  for (const axis of AXES) {
    const r = (saved as Record<string, unknown>)[axis];
    const v = typeof r === 'object' && r !== null ? check(r as Record<string, unknown>) : undefined;
    if (v === undefined) return undefined;
    out[axis] = v;
  }
  return out as Record<typeof AXES[number], T>;
}
const quadRate = ({ centre, max, expo }: Record<string, unknown>): QuadRate | undefined =>
  isNumber(centre) && isNumber(max) && isNumber(expo)
    ? { centre: clamp(centre, 0, QUAD_CENTRE_MAX), max: clamp(max, 0, QUAD_RATE_MAX), expo: clamp(expo, 0, 1) }
    : undefined;
const stickRate = ({ rate, expo }: Record<string, unknown>): StickRate | undefined =>
  isNumber(rate) && isNumber(expo) ? { rate: clamp(rate, STICK_RATE_MIN, 1), expo: clamp(expo, 0, 1) } : undefined;

/** Keeps the valid parts of a stored profile's setups; drops the rest. */
export function normalizeSetups(saved: unknown): Record<string, AircraftSetup> {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
  const out: Record<string, AircraftSetup> = {};
  for (const [id, s] of Object.entries(saved)) {
    if (typeof s !== 'object' || s === null) continue;
    const { cameraTilt: tilt, quadRates, stickRates } = s as Record<string, unknown>;
    const setup: AircraftSetup = {};
    if (isNumber(tilt)) setup.cameraTilt = clamp(tilt, 0, CAMERA_TILT_MAX);
    const quad = axes(quadRates, quadRate);
    if (quad) setup.quadRates = quad;
    const stick = axes(stickRates, stickRate);
    if (stick) setup.stickRates = stick;
    if (Object.keys(setup).length) out[id] = setup;
  }
  return out;
}
