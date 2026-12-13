// Keyboard bindings. Keys are KeyboardEvent.code values ("KeyW", "ArrowUp"): the physical
// key, whatever the layout prints on it. Plain strings, so no DOM here.

import { DIGITAL_START } from './input.ts';

export const KEY_ACTIONS = [
  'throttleUp', 'throttleDown', 'yawLeft', 'yawRight',
  'noseDown', 'noseUp', 'rollLeft', 'rollRight',
  'flapsDown', 'flapsUp', 'reset', 'view', 'fastForward', 'flightMode', 'brake',
] as const;
export type KeyAction = typeof KEY_ACTIONS[number];
export type KeyBindings = Record<KeyAction, string>;

/**
 * Arrows = elevator and aileron, W/S = throttle, A/D = rudder (Mode 2 sides), F/G = flaps,
 * T = fast forward (time), M = next flight mode (assist level), B = wheel brakes (held).
 */
export const defaultKeys = (): KeyBindings => ({
  throttleUp: 'KeyW', throttleDown: 'KeyS', yawLeft: 'KeyA', yawRight: 'KeyD',
  noseDown: 'ArrowUp', noseUp: 'ArrowDown', rollLeft: 'ArrowLeft', rollRight: 'ArrowRight',
  flapsDown: 'KeyF', flapsUp: 'KeyG', reset: 'KeyR', view: 'KeyV', fastForward: 'KeyT',
  flightMode: 'KeyM', brake: 'KeyB',
});

/** Keeps each stored key that is a non-empty string; anything else gets its default. */
export function normalizeKeys(saved: unknown): KeyBindings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const d = defaultKeys();
  for (const action of KEY_ACTIONS) {
    const code = s[action];
    if (typeof code === 'string' && code) d[action] = code;
  }
  return d;
}

/**
 * How the keys fly: roll, pitch and yaw are the share of the control's throw a press gives at
 * first (held, it climbs to full; see DigitalSticks); throttle is how fast the throttle keys
 * move power, in full travel per second. Defaults: DIGITAL_START and one second.
 */
export interface KeyRates { roll: number; pitch: number; yaw: number; throttle: number }
export const KEY_STICK_RATES = { min: 0.1, max: 1 } as const;
export const KEY_THROTTLE_RATES = { min: 0.25, max: 2 } as const;
export const defaultKeyRates = (): KeyRates => ({ ...DIGITAL_START, throttle: 1 });

/** Keeps each stored rate that is a number, within its range; anything else gets its default. */
export function normalizeKeyRates(saved: unknown): KeyRates {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const d = defaultKeyRates();
  const num = (v: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
  return {
    roll: num(s.roll, KEY_STICK_RATES, d.roll),
    pitch: num(s.pitch, KEY_STICK_RATES, d.pitch),
    yaw: num(s.yaw, KEY_STICK_RATES, d.yaw),
    throttle: num(s.throttle, KEY_THROTTLE_RATES, d.throttle),
  };
}

/** Binds a key to an action. If another action had that key, it takes this action's old one. */
export function bindKey(keys: KeyBindings, action: KeyAction, code: string): KeyBindings {
  const next = { ...keys };
  const other = KEY_ACTIONS.find((a) => a !== action && keys[a] === code);
  if (other) next[other] = keys[action];
  next[action] = code;
  return next;
}
