// A quad's rates, as Betaflight's flight controller has them: five types, each three numbers
// per axis (rc_rates, rates, rc_expo) turned into a turn rate for the stick. The numbers are
// kept as Betaflight's configurator shows them, so a player can copy them from their quad.
// Formulas from Betaflight's src/main/fc/rc.c (apply*Rates); Quick with its default
// (quick_rates_rc_expo off).

export const RATES_TYPES = ['betaflight', 'raceflight', 'kiss', 'actual', 'quick'] as const;
export type RatesType = typeof RATES_TYPES[number];
export const AXES = ['roll', 'pitch', 'yaw'] as const;
export type Axis = typeof AXES[number];

/** One axis's three numbers, as the configurator shows them for the type. */
export interface AxisRates { rcRate: number; rate: number; expo: number }
export type QuadRates = { type: RatesType } & Record<Axis, AxisRates>;

/** A number's range and step on the configurator. */
export interface RateField { min: number; max: number; step: number }
/** Each type's fields: rcRate, rate, expo. */
export const RATE_FIELDS: Record<RatesType, Record<keyof AxisRates, RateField>> = {
  betaflight: { rcRate: { min: 0.01, max: 2.55, step: 0.01 }, rate: { min: 0, max: 1, step: 0.01 }, expo: { min: 0, max: 1, step: 0.01 } },
  raceflight: { rcRate: { min: 10, max: 2550, step: 10 }, rate: { min: 0, max: 255, step: 1 }, expo: { min: 0, max: 100, step: 1 } },
  kiss: { rcRate: { min: 0.01, max: 2.55, step: 0.01 }, rate: { min: 0, max: 0.99, step: 0.01 }, expo: { min: 0, max: 1, step: 0.01 } },
  actual: { rcRate: { min: 10, max: 2000, step: 10 }, rate: { min: 0, max: 2000, step: 10 }, expo: { min: 0, max: 1, step: 0.01 } },
  quick: { rcRate: { min: 0.01, max: 2.55, step: 0.01 }, rate: { min: 0, max: 2000, step: 10 }, expo: { min: 0, max: 1, step: 0.01 } },
};

/** Betaflight's limit on any turn rate, °/s. */
export const SETPOINT_LIMIT = 1998;
const RC_RATE_INCREMENTAL = 14.54;

/** Betaflight's rates as it ships (Actual since 4.3). */
export const DEFAULT_RATES: QuadRates = {
  type: 'actual',
  roll: { rcRate: 70, rate: 670, expo: 0.54 },
  pitch: { rcRate: 70, rate: 670, expo: 0.54 },
  yaw: { rcRate: 70, rate: 670, expo: 0.54 },
};

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/** 1/(1 - x), kept finite as the firmware does. */
const superFactor = (x: number) => 1 / clamp(1 - x, 0.01, 1);

/** The turn rate, °/s, for a stick (-1..1) on one axis. */
export function rateAt(type: RatesType, r: AxisRates, stick: number): number {
  const x = stick, a = Math.abs(stick);
  let out: number;
  switch (type) {
    case 'betaflight': {
      const curved = x * a ** 3 * r.expo + x * (1 - r.expo);
      const rc = r.rcRate > 2 ? r.rcRate + RC_RATE_INCREMENTAL * (r.rcRate - 2) : r.rcRate;
      out = 200 * rc * curved * (r.rate ? superFactor(a * r.rate) : 1);
      break;
    }
    case 'raceflight': {
      const curved = (1 + 0.01 * r.expo * (x * x - 1)) * x;
      out = r.rcRate * curved * (1 + a * r.rate * 0.01);
      break;
    }
    case 'kiss': {
      const curved = x ** 3 * r.expo + x * (1 - r.expo);
      out = 200 * r.rcRate * curved * superFactor(a * r.rate);
      break;
    }
    case 'actual': {
      const curved = a * (x ** 5 * r.expo + x * (1 - r.expo));
      out = x * r.rcRate + Math.max(0, r.rate - r.rcRate) * curved;
      break;
    }
    case 'quick': {
      const rc = r.rcRate * 200, top = Math.max(r.rate, rc);
      const k = (top / rc - 1) / (top / rc);
      const curve = a ** 3 * r.expo + a * (1 - r.expo);
      out = x * rc * superFactor(curve * k);
      break;
    }
  }
  return clamp(out, -SETPOINT_LIMIT, SETPOINT_LIMIT);
}

/** °/s per unit of stick at the centre, and the rate at full stick. */
export function centreAndMax(type: RatesType, r: AxisRates) {
  const tiny = 1e-4;
  return { centre: rateAt(type, r, tiny) / tiny, max: rateAt(type, r, 1) };
}

/** A field rounded to its step and kept in its range. */
function fit(field: RateField, v: number) {
  const steps = Math.round((clamp(v, field.min, field.max) - field.min) / field.step);
  return +(field.min + steps * field.step).toFixed(4);
}
/** All three fields rounded and in range. */
export function tidyAxis(type: RatesType, r: AxisRates): AxisRates {
  const f = RATE_FIELDS[type];
  return { rcRate: fit(f.rcRate, r.rcRate), rate: fit(f.rate, r.rate), expo: fit(f.expo, r.expo) };
}

/** The type's numbers with this centre and full-stick rate, for an expo (its shape). */
function derive(type: RatesType, centre: number, max: number, expo: number): AxisRates {
  switch (type) {
    case 'actual': return { rcRate: centre, rate: max, expo };
    case 'quick': return { rcRate: centre / 200, rate: max, expo };
    case 'kiss': {
      const rc = centre / (200 * (1 - expo));
      return { rcRate: rc, rate: 1 - 200 * rc / max, expo };
    }
    case 'betaflight': {
      const rc = centre / (200 * (1 - expo)); // with the boost above 2 undone
      return { rcRate: rc > 2 ? 2 + (rc - 2) / (1 + RC_RATE_INCREMENTAL) : rc, rate: 1 - 200 * rc / max, expo };
    }
    case 'raceflight': {
      const rc = centre / (1 - expo / 100);
      return { rcRate: rc, rate: (max / rc - 1) * 100, expo };
    }
  }
}

/**
 * One axis in another type: the same rate at full stick (as far as the type's steps allow),
 * and the closest curve on the way there. Types differ in shape (Betaflight's super rate is
 * a hyperbola, Actual a polynomial), so the middle of the stick can only be matched closely.
 */
export function convertAxis(from: RatesType, r: AxisRates, to: RatesType): AxisRates {
  if (from === to) return r;
  const { centre, max } = centreAndMax(from, r);
  const samples = Array.from({ length: 21 }, (_, i) => i / 20);
  const target = samples.map((x) => rateAt(from, r, x));
  // Full stick counts most: the flip rate is what a pilot notices first.
  const error = (c: AxisRates) => samples.reduce((sum, x, i) => sum + (rateAt(to, c, x) - target[i]) ** 2, 0)
    + 20 * (rateAt(to, c, 1) - max) ** 2;
  const f = RATE_FIELDS[to].expo;
  let best = tidyAxis(to, derive(to, centre, max, 0)), bestError = error(best);
  // Expo over its range, and the centre from half to twice the original's.
  for (let e = f.min; e <= f.max * 0.995 + 1e-9; e += f.step) {
    for (let k = 0; k <= 40; k++) {
      const candidate = tidyAxis(to, derive(to, centre * 2 ** (k / 20 - 1), max, e));
      const err = error(candidate);
      if (err < bestError) { best = candidate; bestError = err; }
    }
  }
  return best;
}

export function convertRates(rates: QuadRates, to: RatesType): QuadRates {
  if (rates.type === to) return rates;
  return {
    type: to,
    roll: convertAxis(rates.type, rates.roll, to),
    pitch: convertAxis(rates.type, rates.pitch, to),
    yaw: convertAxis(rates.type, rates.yaw, to),
  };
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Stored rates checked: every axis there and in range, or undefined. Rates saved before the
 * types came ({ centre, max, expo } per axis) are read as Actual.
 */
export function normalizeRates(saved: unknown): QuadRates | undefined {
  if (typeof saved !== 'object' || saved === null) return undefined;
  const s = saved as Record<string, unknown>;
  const type = (RATES_TYPES as readonly unknown[]).includes(s.type) ? s.type as RatesType : 'actual';
  const out = { type } as QuadRates;
  for (const axis of AXES) {
    const r = s[axis] as Record<string, unknown> | null | undefined;
    if (typeof r !== 'object' || r === null) return undefined;
    const rcRate = r.rcRate ?? r.centre, rate = r.rate ?? r.max, expo = r.expo;
    if (!isNumber(rcRate) || !isNumber(rate) || !isNumber(expo)) return undefined;
    out[axis] = tidyAxis(type, { rcRate, rate, expo });
  }
  return out;
}
