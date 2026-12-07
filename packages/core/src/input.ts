// Device-independent transmitter mapping. A "raw channel" is any axis OR button value,
// so a radio whose switches show up as triggers (buttons) can still be assigned.

export type ControlName = 'roll' | 'pitch' | 'yaw' | 'throttle';
export const CONTROL_NAMES: ControlName[] = ['throttle', 'yaw', 'pitch', 'roll'];

/**
 * Controls beyond the four sticks, by function, never by channel: an aircraft asks for
 * "flightMode", and each player's mapping says which switch drives it. Add new ones here.
 * - lever: 0..1 and stays where it is put (like the throttle)
 * - switch: a position from 0 to positions - 1
 */
export const AUX_CONTROLS = {
  collective: { kind: 'lever' }, // helicopter blade pitch
  flaps: { kind: 'lever' },
  gear: { kind: 'switch', positions: 2 }, // 0 = up, 1 = down
  flightMode: { kind: 'switch', positions: 3 }, // what each position means is the aircraft's
  arm: { kind: 'switch', positions: 2 }, // drone motors: 0 = disarmed
} as const satisfies Record<string, { kind: 'lever' } | { kind: 'switch'; positions: number }>;
export type AuxName = keyof typeof AUX_CONTROLS;
export const AUX_NAMES = Object.keys(AUX_CONTROLS) as AuxName[];

/** Every control a mapping can bind. */
export type InputName = ControlName | AuxName;
export const isInputName = (s: string): s is InputName =>
  (CONTROL_NAMES as string[]).includes(s) || Object.hasOwn(AUX_CONTROLS, s);

/** What the player is doing, as the flight model reads it. aux holds only what is bound. */
export interface Controls {
  roll: number; pitch: number; yaw: number; throttle: number;
  aux?: Partial<Record<AuxName, number>>;
}

/** Sticks centred, throttle off. */
export const NEUTRAL: Readonly<Controls> = Object.freeze({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Combines every input in use (controllers, keyboard, touch sticks…) so they all work at
 * once. Stick controls add up, clamped to -1..1; throttle and levers take the highest, so
 * one input can add power but cannot cut another's; a switch takes the last input's
 * position (list controllers last so they win). No inputs gives NEUTRAL.
 */
export function combineInputs(inputs: readonly Controls[]): Controls {
  const out = { ...NEUTRAL };
  const aux: Partial<Record<AuxName, number>> = {};
  for (const c of inputs) {
    out.roll += c.roll;
    out.pitch += c.pitch;
    out.yaw += c.yaw;
    out.throttle = Math.max(out.throttle, c.throttle);
    for (const [name, v] of Object.entries(c.aux ?? {}) as [AuxName, number][]) {
      aux[name] = AUX_CONTROLS[name].kind === 'lever' ? Math.max(aux[name] ?? 0, v) : v;
    }
  }
  const sticks = { roll: clamp1(out.roll), pitch: clamp1(out.pitch), yaw: clamp1(out.yaw), throttle: out.throttle };
  return Object.keys(aux).length ? { ...sticks, aux } : sticks;
}
export interface Range { min: number; max: number }
export interface Binding { channel: number; rest: number; min: number; max: number; sign: 1 | -1 }
/** The four sticks are always bound; aux controls only when the player (or a default) binds them. */
export type Mapping = Record<ControlName, Binding> & Partial<Record<AuxName, Binding>>;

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

/** A switch's position: its travel split evenly into positions (0 at the low end). */
export function readSwitch(raw: number[], b: Binding, positions: number): number {
  return Math.round(readThrottle(raw, b) * (positions - 1));
}

export function readControls(raw: number[], m: Mapping): Controls {
  const sticks = {
    roll: readCentred(raw, m.roll),
    pitch: readCentred(raw, m.pitch),
    yaw: readCentred(raw, m.yaw),
    throttle: readThrottle(raw, m.throttle),
  };
  const aux: Partial<Record<AuxName, number>> = {};
  for (const name of AUX_NAMES) {
    const b = m[name];
    if (!b) continue;
    const spec = AUX_CONTROLS[name];
    aux[name] = spec.kind === 'switch' ? readSwitch(raw, b, spec.positions) : readThrottle(raw, b);
  }
  return Object.keys(aux).length ? { ...sticks, aux } : sticks;
}

/** A self-centring stick must rest well inside its travel, or one direction is lost. */
export function isCentred(b: Binding): boolean {
  const margin = (b.max - b.min) * 0.25;
  return b.rest - b.min > margin && b.max - b.rest > margin;
}
