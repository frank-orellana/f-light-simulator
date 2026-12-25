// Wind for World.air (FLIGHT_MODEL.md, step 5): a steady wind that grows with height above the
// ground, gusts on top of it, and slope lift where the wind meets rising ground. windyWorld wraps
// any World, so every flight model flies in the same air. Off until a setting turns it on
// (windFor, FlightSession.wind).
// The step allocates nothing: air() fills and returns one object.
import type { FlightMode } from './aircraft.ts';
import type { Vec3 } from './math.ts';
import type { Air, World } from './world.ts';

export interface Wind {
  /** Mean speed 10 m above the ground, m/s. */
  speed: number;
  /** Where it blows from, rad: 0 from +z (north), positive towards +x (east), like Structure.heading. */
  from: number;
  /** Gusts: the typical (rms) change of speed along the wind 10 m up, m/s; 0 or missing: steady. They ride on the wind: none without it. */
  gust?: number;
  /** Picks the gusts' pattern; the same seed gives the same gusts. */
  seed?: number;
  /** Slope lift: how much rising ground turns the wind upward, 0 to 1 (default 1, none: 0). */
  slope?: number;
}

/** Height the speed is given at, m (the weather stations' 10 m). */
export const WIND_HEIGHT = 10;
/** The wind grows with height as (h / 10 m)^this: open country, the 1/7 power law. */
export const WIND_SHEAR = 1 / 7;
/** Up to this height above the ground the profile is cut off (m): above it, the speed stays. */
export const WIND_TOP = 300;
/** Slope lift fades with height above the ground: e^(-h / this), m. */
export const SLOPE_DEPTH = 60;
/** Half the distance the ground's slope is measured over, m: wide enough that a roof's edge is no cliff. */
const SLOPE_STEP = 10;
/** The steepest slope counted (rise over run): a wall still lifts no more than a 45° hill. */
const SLOPE_MAX = 1;

/** The steady wind's speed at h metres above the ground: 0 on it, `speed` at 10 m. */
export function windAt(speed: number, h: number): number {
  if (h <= 0 || speed <= 0) return 0;
  return speed * (Math.min(h, WIND_TOP) / WIND_HEIGHT) ** WIND_SHEAR;
}

// Gusts: three waves per axis with unrelated periods (about 3 to 20 s) and phases from the seed,
// frozen into the air and carried along by the mean wind, so an aircraft flying upwind meets
// them sooner. Their sum has an rms of 1 before scaling.
const PERIODS = [19.3, 7.7, 3.1];
const WEIGHTS = [1.06, 0.78, 0.52]; // rms: sqrt(sum w² / 2) = 1
/** The vertical and sideways gusts, as a share of the ones along the wind. */
const SIDE = 0.6, UP = 0.4;

function phases(seed: number): number[] {
  const out: number[] = [];
  // Spread out first: seeds next to each other (1, 2, 3) would give nearly the same phases.
  let s = Math.imul(Math.floor(seed) + 1, 0x9e3779b1) >>> 0 || 1;
  for (let i = 0; i < 9; i++) {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    out.push((s / 4294967296) * Math.PI * 2);
  }
  return out;
}

/** The gust shape for one axis (0 along, 1 across, 2 up) at time t: rms 1, mean 0. */
function wave(p: readonly number[], axis: number, t: number): number {
  let sum = 0;
  for (let i = 0; i < 3; i++) sum += WEIGHTS[i] * Math.sin((2 * Math.PI * t) / PERIODS[i] + p[axis * 3 + i]);
  return sum;
}

/**
 * The world as given, in this wind. Density comes from the world under it; the wind it gives
 * is added to.
 */
export function windyWorld(base: World, wind: Wind): World {
  const air: Air = { density: 1.225, wind: [0, 0, 0] };
  const p = phases(wind.seed ?? 1);
  // The way it blows to: from +z means blowing towards -z.
  const ax = -Math.sin(wind.from), az = -Math.cos(wind.from);
  const gust = wind.gust ?? 0, lift = wind.slope ?? 1;
  return {
    heightAt: (x, z, below) => base.heightAt(x, z, below),
    touchAt: (point, out, from) => base.touchAt(point, out, from),
    air(position: Vec3, time: number): Air {
      const under = base.air(position, time);
      const [x, y, z] = position;
      const h = y - base.heightAt(x, z);
      const shape = wind.speed > 0 ? windAt(1, h) : 0;
      let along = wind.speed * shape, side = 0, up = 0;
      if (gust > 0 && shape > 0) {
        // Frozen turbulence: what passes a point at t passed the point upwind of it earlier.
        const t = time - (x * ax + z * az) / Math.max(wind.speed, 1);
        along += gust * shape * wave(p, 0, t);
        side = gust * SIDE * shape * wave(p, 1, t);
        up = gust * UP * shape * wave(p, 2, t);
      }
      if (lift > 0 && along !== 0 && h > 0) {
        // Air blown up a slope has to rise: the wind along the ground's rise, fading with height.
        const e = SLOPE_STEP;
        const rise = (base.heightAt(x + ax * e, z + az * e) - base.heightAt(x - ax * e, z - az * e)) / (2 * e);
        up += lift * along * Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, rise)) * Math.exp(-h / SLOPE_DEPTH);
      }
      air.density = under.density;
      // Across: level and square to the way it blows, (-az, 0, ax).
      air.wind[0] = under.wind[0] + ax * along - az * side;
      air.wind[1] = under.wind[1] + up;
      air.wind[2] = under.wind[2] + az * along + ax * side;
      return air;
    },
  };
}

/** The wind setting (Profile.wind): still air, a light breeze, or a gusty day. Off by default. */
export const WIND_SETTINGS = ['off', 'light', 'gusty'] as const;
export type WindSetting = typeof WIND_SETTINGS[number];
export const DEFAULT_WIND: WindSetting = 'off';
/** What each setting blows: m/s 10 m up, and its gusts' rms (ESTIMATE: a calm-ish and a breezy day at the field). */
export const WIND_PRESETS: Record<Exclude<WindSetting, 'off'>, { speed: number; gust: number }> = {
  light: { speed: 3, gust: 0.7 },
  gusty: { speed: 6, gust: 2.5 },
};

/**
 * The wind a setting blows, or undefined for still air. It comes from where the start faces
 * (heading, rad), as a field's runway is laid into the usual wind, so take-offs are into it.
 */
export function windFor(setting: WindSetting, heading: number): Wind | undefined {
  return setting === 'off' ? undefined : { ...WIND_PRESETS[setting], from: heading, seed: 1 };
}

/** The setting flown in a mode: free flight only, so lessons, races and missions keep still air. */
export const windIn = (setting: WindSetting, mode: FlightMode): WindSetting => (mode === 'freeflight' ? setting : 'off');
