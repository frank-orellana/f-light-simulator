// How the player has set up each aircraft, as on the bench at the field: the FPV (or onboard) camera's
// angle, and the rates: a quad's flight controller's (its easy and trainer levels' own too), or
// an airplane's radio dual rates and expo. Saved in the profile per aircraft; every stored value is checked on load.
import type { AirplaneLook, FlightSpec } from './aircraft.ts';
import { ComponentAirplane } from './airplane.ts';
import type { FlightModel } from './flightModel.ts';
import { Helicopter } from './helicopter.ts';
import { FULL_THROWS, type StickRate, type StickRates } from './input.ts';
import { LEVEL_RATES, Quadcopter, RATED_LEVELS, type RatedLevel } from './quadcopter.ts';
import { AXES, DEFAULT_RATES, normalizeRates, tidyAxis, type AxisRates, type QuadRates } from './rates.ts';

export interface AircraftSetup {
  /** How far the FPV camera, or an RC airplane's onboard one, tilts up, degrees (below 0: down). Missing: the aircraft's own. */
  cameraTilt?: number;
  /** The FPV camera's vertical field of view, degrees (its lens). Missing: the aircraft's own. */
  cameraFov?: number;
  /** A quad's rates in acro and sport (rates.ts), in the type the player picked. Missing: its own. */
  quadRates?: QuadRates;
  /** A quad's easy and trainer levels' own rates, as Actual rates (quadcopter.ts, LEVEL_RATES). Missing: as built. */
  levelRates?: Partial<Record<RatedLevel, AxisRates>>;
  /** An airplane's dual rates and expo. Missing: full throw, no expo. */
  stickRates?: StickRates;
  /** An airplane's automatic wheel brakes at idle, in every assist level. Missing: easy and trainer only. */
  autoBrake?: boolean;
}

/** Steepest FPV camera angle, degrees: racers fly up to about 50. */
export const CAMERA_TILT_MAX = 60;
/** Furthest an airplane's onboard camera tilts down, degrees; a drone's never does. */
export const CAMERA_TILT_MIN = -40;
/** The FPV camera's narrowest and widest vertical field of view, degrees. */
export const CAMERA_FOV = { min: 60, max: 120 } as const;
/** The least dual rate, a share of the throw: below it a control hardly moves. */
export const STICK_RATE_MIN = 0.1;
const DEG = Math.PI / 180;

/** The FPV or onboard camera's angle this setup gives, degrees; undefined for aircraft without one. */
export function cameraTilt(look: AirplaneLook, setup?: AircraftSetup) {
  const { cockpit: { fpv }, onboard } = look;
  if (!fpv && !onboard.camera) return undefined;
  return setup?.cameraTilt ?? Math.round((fpv ? fpv.tilt : -onboard.pitchDown) / DEG);
}

/** The FPV camera's vertical field of view this setup gives, degrees; undefined without one. */
export function cameraFov(look: AirplaneLook, setup?: AircraftSetup) {
  const fpv = look.cockpit.fpv;
  if (!fpv) return undefined;
  return setup?.cameraFov ?? Math.round(fpv.fov / DEG);
}

/** The rates this setup gives: a quad's flight controller's, or a radio's (airplanes, helicopters). */
export function ratesOf(flight: FlightSpec, setup?: AircraftSetup):
  { model: 'quad'; rates: QuadRates } | { model: 'airplane'; rates: StickRates } {
  return flight.model === 'quad'
    ? { model: 'quad', rates: setup?.quadRates ?? flight.spec.rates ?? DEFAULT_RATES }
    : { model: 'airplane', rates: setup?.stickRates ?? FULL_THROWS };
}

/** A quad's easy and trainer rates this setup gives (Actual rates). */
export const levelRatesOf = (setup?: AircraftSetup): Record<RatedLevel, AxisRates> =>
  ({ easy: setup?.levelRates?.easy ?? LEVEL_RATES.easy, trainer: setup?.levelRates?.trainer ?? LEVEL_RATES.trainer });

/** The aircraft's look with the setup applied. */
export function withSetup(look: AirplaneLook, setup?: AircraftSetup): AirplaneLook {
  const { cockpit: { fpv }, onboard } = look;
  if (!fpv && onboard.camera && setup?.cameraTilt !== undefined) return { ...look, onboard: { ...onboard, pitchDown: -setup.cameraTilt * DEG } };
  if (!fpv || (setup?.cameraTilt === undefined && setup?.cameraFov === undefined)) return look;
  return {
    ...look,
    cockpit: {
      ...look.cockpit,
      fpv: {
        tilt: setup.cameraTilt === undefined ? fpv.tilt : setup.cameraTilt * DEG,
        fov: setup.cameraFov === undefined ? fpv.fov : setup.cameraFov * DEG,
      },
    },
  };
}

/** Puts the setup's rates into a flight model, flying or not. */
export function applySetup(model: FlightModel, setup?: AircraftSetup) {
  if (model instanceof Quadcopter) {
    model.rates = setup?.quadRates ?? model.spec.rates ?? DEFAULT_RATES;
    model.levelRates = { ...setup?.levelRates };
  }
  else if (model instanceof ComponentAirplane || model instanceof Helicopter) model.stickRates = setup?.stickRates ?? FULL_THROWS;
  if (model instanceof ComponentAirplane) model.autoBrake = setup?.autoBrake;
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
/** Stored level rates: each level kept only if all three numbers are there, in Actual's range. */
function levelRates(saved: unknown) {
  if (typeof saved !== 'object' || saved === null) return undefined;
  const out: Partial<Record<RatedLevel, AxisRates>> = {};
  for (const level of RATED_LEVELS) {
    const r = (saved as Record<string, unknown>)[level];
    if (typeof r !== 'object' || r === null) continue;
    const { rcRate, rate, expo } = r as Record<string, unknown>;
    if (isNumber(rcRate) && isNumber(rate) && isNumber(expo)) out[level] = tidyAxis('actual', { rcRate, rate, expo });
  }
  return Object.keys(out).length ? out : undefined;
}
const stickRate = ({ rate, expo }: Record<string, unknown>): StickRate | undefined =>
  isNumber(rate) && isNumber(expo) ? { rate: clamp(rate, STICK_RATE_MIN, 1), expo: clamp(expo, 0, 1) } : undefined;

/** Keeps the valid parts of a stored profile's setups; drops the rest. */
export function normalizeSetups(saved: unknown): Record<string, AircraftSetup> {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
  const out: Record<string, AircraftSetup> = {};
  for (const [id, s] of Object.entries(saved)) {
    if (typeof s !== 'object' || s === null) continue;
    const { cameraTilt: tilt, cameraFov: fov, quadRates, levelRates: levels, stickRates, autoBrake } = s as Record<string, unknown>;
    const setup: AircraftSetup = {};
    if (isNumber(tilt)) setup.cameraTilt = clamp(tilt, CAMERA_TILT_MIN, CAMERA_TILT_MAX);
    if (isNumber(fov)) setup.cameraFov = clamp(fov, CAMERA_FOV.min, CAMERA_FOV.max);
    const quad = normalizeRates(quadRates);
    if (quad) setup.quadRates = quad;
    const own = levelRates(levels);
    if (own) setup.levelRates = own;
    const stick = axes(stickRates, stickRate);
    if (stick) setup.stickRates = stick;
    if (typeof autoBrake === 'boolean') setup.autoBrake = autoBrake;
    if (Object.keys(setup).length) out[id] = setup;
  }
  return out;
}
