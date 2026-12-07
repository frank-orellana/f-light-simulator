// Device-independent transmitter mapping. A "raw channel" is any axis OR button value,
// so a radio whose switches show up as triggers (buttons) can still be assigned.

export type ControlName = 'roll' | 'pitch' | 'yaw' | 'throttle';
export const CONTROL_NAMES: ControlName[] = ['throttle', 'yaw', 'pitch', 'roll'];

export interface Controls { roll: number; pitch: number; yaw: number; throttle: number }

/** Sticks centred, throttle off. */
export const NEUTRAL: Readonly<Controls> = Object.freeze({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Combines every input in use (controllers, keyboard, touch sticks…) so they all work at
 * once. Stick controls add up, clamped to -1..1; throttle takes the highest, so one input
 * can add power but cannot cut another's. No inputs gives NEUTRAL.
 */
export function combineInputs(inputs: readonly Controls[]): Controls {
  const out = { ...NEUTRAL };
  for (const c of inputs) {
    out.roll += c.roll;
    out.pitch += c.pitch;
    out.yaw += c.yaw;
    out.throttle = Math.max(out.throttle, c.throttle);
  }
  return { roll: clamp1(out.roll), pitch: clamp1(out.pitch), yaw: clamp1(out.yaw), throttle: out.throttle };
}
export interface Range { min: number; max: number }
export interface Binding { channel: number; rest: number; min: number; max: number; sign: 1 | -1 }
export type Mapping = Record<ControlName, Binding>;

export function readRaw(pad: {
  axes: ReadonlyArray<number>;
  buttons: ReadonlyArray<{ value: number }>;
}): number[] {
  return [...pad.axes, ...pad.buttons.map((b) => b.value)];
}

export function updateRanges(ranges: Range[], raw: number[]): Range[] {
  return raw.map((v, i) => {
    const r = ranges[i] ?? { min: v, max: v };
    return { min: Math.min(r.min, v), max: Math.max(r.max, v) };
  });
}

/** Find the unassigned channel that moved furthest from rest (at least 30% of its travel). */
export function detectBinding(
  rest: number[], current: number[], ranges: Range[], used: number[],
): Binding | null {
  let best: Binding | null = null;
  let bestMove = 0.3;
  current.forEach((value, channel) => {
    const r = ranges[channel];
    const start = rest[channel];
    if (!r || start === undefined || used.includes(channel) || r.max - r.min < 0.2) return;
    const move = Math.abs(value - start) / (r.max - r.min);
    if (move > bestMove) {
      bestMove = move;
      best = { channel, rest: start, min: r.min, max: r.max, sign: value > start ? 1 : -1 };
    }
  });
  return best;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Self-centring controls: -1..1 around the captured rest position. */
export function readCentred(raw: number[], b: Binding): number {
  const offset = (raw[b.channel] ?? b.rest) - b.rest;
  const span = offset >= 0 ? b.max - b.rest : b.rest - b.min;
  return span > 0 ? clamp((offset / span) * b.sign, -1, 1) + 0 : 0; // + 0 turns -0 into 0
}

/** Throttle has no centre: 0 at the low end of travel, 1 at the high end. */
export function readThrottle(raw: number[], b: Binding): number {
  const span = b.max - b.min;
  if (span <= 0) return 0;
  const t = clamp(((raw[b.channel] ?? b.rest) - b.min) / span, 0, 1);
  return b.sign === 1 ? t : 1 - t;
}

export function readControls(raw: number[], m: Mapping): Controls {
  return {
    roll: readCentred(raw, m.roll),
    pitch: readCentred(raw, m.pitch),
    yaw: readCentred(raw, m.yaw),
    throttle: readThrottle(raw, m.throttle),
  };
}

/** A self-centring stick must rest well inside its travel, or one direction is lost. */
export function isCentred(b: Binding): boolean {
  const margin = (b.max - b.min) * 0.25;
  return b.rest - b.min > margin && b.max - b.rest > margin;
}
