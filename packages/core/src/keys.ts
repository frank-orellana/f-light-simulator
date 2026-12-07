// Keyboard bindings. Keys are KeyboardEvent.code values ("KeyW", "ArrowUp"): the physical
// key, whatever the layout prints on it. Plain strings, so no DOM here.
import type { Controls } from './input.ts';

export const KEY_ACTIONS = [
  'throttleUp', 'throttleDown', 'yawLeft', 'yawRight',
  'noseDown', 'noseUp', 'rollLeft', 'rollRight',
  'reset', 'view',
] as const;
export type KeyAction = typeof KEY_ACTIONS[number];
export type KeyBindings = Record<KeyAction, string>;

/** Arrows = elevator and aileron, W/S = throttle, A/D = rudder (Mode 2 sides). */
export const defaultKeys = (): KeyBindings => ({
  throttleUp: 'KeyW', throttleDown: 'KeyS', yawLeft: 'KeyA', yawRight: 'KeyD',
  noseDown: 'ArrowUp', noseUp: 'ArrowDown', rollLeft: 'ArrowLeft', rollRight: 'ArrowRight',
  reset: 'KeyR', view: 'KeyV',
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

/** Binds a key to an action. If another action had that key, it takes this action's old one. */
export function bindKey(keys: KeyBindings, action: KeyAction, code: string): KeyBindings {
  const next = { ...keys };
  const other = KEY_ACTIONS.find((a) => a !== action && keys[a] === code);
  if (other) next[other] = keys[action];
  next[action] = code;
  return next;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * Adds the keyboard to another input (a controller or the touch sticks), so both work at
 * once. Stick controls add up; throttle takes the higher, so keys can add power but cannot
 * cut a radio's.
 */
export function combineControls(a: Controls, b: Controls): Controls {
  return {
    roll: clamp(a.roll + b.roll, -1, 1),
    pitch: clamp(a.pitch + b.pitch, -1, 1),
    yaw: clamp(a.yaw + b.yaw, -1, 1),
    throttle: Math.max(a.throttle, b.throttle),
  };
}
