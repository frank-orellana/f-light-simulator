// Keyboard bindings. Keys are KeyboardEvent.code values ("KeyW", "ArrowUp"): the physical
// key, whatever the layout prints on it. Plain strings, so no DOM here.

import type { AuxGroup } from './auxGroups.ts';
import { DIGITAL_START, type AuxName } from './input.ts';

export const KEY_ACTIONS = [
  'throttleUp', 'throttleDown', 'yawLeft', 'yawRight',
  'noseDown', 'noseUp', 'rollLeft', 'rollRight',
  'flapsDown', 'flapsUp', 'reset', 'view', 'fastForward', 'flightMode', 'brake',
  'arm', 'turtle', 'gear', 'throttleHold', 'parkingBrake', 'spoilers', 'trimNoseDown', 'trimNoseUp', 'resetView',
  'lookLeft', 'lookRight', 'lookUp', 'lookDown', 'outsideView', 'engineStop', 'rescue', 'checklist',
] as const;
export type KeyAction = typeof KEY_ACTIONS[number];
/** An empty string: no key (a saved key already had the default of an action added later). */
export type KeyBindings = Record<KeyAction, string>;

/**
 * Keys that flip a switch (AUX_CONTROLS) on each press. Until its key is first pressed, the
 * keyboard leaves the switch unset, so the aircraft does what it does with no switch (a drone
 * arms on its own; easy and trainer flip a drone back over).
 */
export const KEY_SWITCHES = ['arm', 'turtle', 'gear', 'throttleHold', 'parkingBrake', 'spoilers', 'engineStop'] as const satisfies readonly (KeyAction & AuxName)[];
export type KeySwitch = typeof KEY_SWITCHES[number];

/**
 * The keys in the groups of the controller setup (auxGroups.ts), after the sticks; the menu
 * (Escape, fixed) goes with Simulator.
 */
export const KEY_GROUPS = {
  sticks: ['throttleUp', 'throttleDown', 'yawLeft', 'yawRight', 'noseDown', 'noseUp', 'rollLeft', 'rollRight'],
  all: ['flightMode', 'rescue'],
  drones: ['arm', 'turtle'],
  airplanes: ['flapsDown', 'flapsUp', 'gear', 'brake', 'parkingBrake', 'spoilers', 'trimNoseDown', 'trimNoseUp', 'engineStop'],
  helicopter: ['throttleHold'],
  simulator: ['reset', 'view', 'fastForward', 'resetView', 'lookLeft', 'lookRight', 'lookUp', 'lookDown', 'outsideView', 'checklist'],
} as const satisfies Record<'sticks' | AuxGroup, readonly KeyAction[]>;
export type KeyGroup = keyof typeof KEY_GROUPS;
export const KEY_GROUP_NAMES = Object.keys(KEY_GROUPS) as KeyGroup[];

/**
 * Arrows = elevator and aileron, W/S = throttle, A/D = rudder (Mode 2 sides), F/G = flaps,
 * T = fast forward (time), M = next flight mode (assist level), B = wheel brakes (held),
 * E = arm the motors, Q = turtle mode, L = landing gear, H = throttle hold, P = parking brake,
 * O = spoilers, I/K = elevator trim nose down/up (held), C = reset view (centre), Z/X = look
 * left/right and U/J = look up/down (held), Y = cockpit or outside, N = engine stop and start,
 * Backspace = rescue (held: back to level), ` (left of 1) = the checklist of a full-size aircraft.
 */
export const defaultKeys = (): KeyBindings => ({
  throttleUp: 'KeyW', throttleDown: 'KeyS', yawLeft: 'KeyA', yawRight: 'KeyD',
  noseDown: 'ArrowUp', noseUp: 'ArrowDown', rollLeft: 'ArrowLeft', rollRight: 'ArrowRight',
  flapsDown: 'KeyF', flapsUp: 'KeyG', reset: 'KeyR', view: 'KeyV', fastForward: 'KeyT',
  flightMode: 'KeyM', brake: 'KeyB', arm: 'KeyE', turtle: 'KeyQ', gear: 'KeyL', throttleHold: 'KeyH',
  parkingBrake: 'KeyP', spoilers: 'KeyO', trimNoseDown: 'KeyI', trimNoseUp: 'KeyK', resetView: 'KeyC',
  lookLeft: 'KeyZ', lookRight: 'KeyX', lookUp: 'KeyU', lookDown: 'KeyJ',
  outsideView: 'KeyY', engineStop: 'KeyN', rescue: 'Backspace', checklist: 'Backquote',
});

/**
 * Keeps each stored key that is a non-empty string; anything else gets its default, or no
 * key ('') when a stored key already holds that default (a key added after it was saved).
 */
export function normalizeKeys(saved: unknown): KeyBindings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const d = defaultKeys();
  const kept = new Set<string>();
  for (const action of KEY_ACTIONS) {
    const code = s[action];
    if (typeof code === 'string' && code) { d[action] = code; kept.add(action); }
  }
  for (const action of KEY_ACTIONS) {
    if (!kept.has(action) && KEY_ACTIONS.some((a) => a !== action && kept.has(a) && d[a] === d[action])) d[action] = '';
  }
  return d;
}

/**
 * How the keys fly: roll, pitch and yaw are the share of the control's throw a press gives at
 * first (held, it climbs to full; see DigitalSticks); throttle is how fast the throttle keys
 * move power, in full travel per second. Defaults: DIGITAL_START and one second.
 */
export interface KeyRates {
  roll: number; pitch: number; yaw: number; throttle: number;
  /** Drones: the power keys spring back to the middle when let go, as a centred throttle stick. */
  springThrottle?: boolean;
}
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
    ...(s.springThrottle === true ? { springThrottle: true } : {}),
  };
}

/** Where a sprung throttle rests with no power key held: the middle. */
export const SPRING_THROTTLE_REST = 0.5;
/**
 * The keyboard's throttle after dt: the power keys (way: 1 up, -1 down, 0 neither) move it at
 * rate (full travel per second). It stays where it is put; sprung, with neither key held, it
 * goes back to the middle twice as fast.
 */
export function stepKeyThrottle(throttle: number, way: number, rate: number, dt: number, spring = false) {
  if (way || !spring) return Math.max(0, Math.min(1, throttle + way * rate * dt));
  const back = 2 * rate * dt, off = throttle - SPRING_THROTTLE_REST;
  return Math.abs(off) <= back ? SPRING_THROTTLE_REST : throttle - Math.sign(off) * back;
}

/** Binds a key to an action. If another action had that key, it takes this action's old one. */
export function bindKey(keys: KeyBindings, action: KeyAction, code: string): KeyBindings {
  const next = { ...keys };
  const other = KEY_ACTIONS.find((a) => a !== action && keys[a] === code);
  if (other) next[other] = keys[action];
  next[action] = code;
  return next;
}
