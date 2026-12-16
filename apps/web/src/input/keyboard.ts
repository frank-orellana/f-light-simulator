import { DigitalSticks, type AuxName, type Controls } from '@f-light/core/input';
import { KEY_SWITCHES, stepKeyThrottle, type KeyBindings, type KeyRates, type KeySwitch } from '@f-light/core/keys';
import type { InputSource } from './sources';

/** Typing in a text field is not flying. */
const typing = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));

/** Flap lever positions past up, as on light aircraft: 10°, 20°, 30°. */
export const FLAP_NOTCHES = 3;

/**
 * An input source flying with the player's key bindings and rates; always in use. onPress also
 * gets every key pressed, for the menus and shortcuts (reset, view).
 */
export function createKeyboard(
  bindings: () => KeyBindings, rates: () => KeyRates, onPress: (code: string) => void,
  /** Whether the throttle keys spring back to the middle now (a drone, with the setting on). */
  sprung: () => boolean = () => false,
) {
  const keys = new Set<string>();
  const ramp = new DigitalSticks();
  let throttle = 0;
  let flaps = 0; // in notches: a key press moves the lever one
  // Switches flipped by a key (arm, turtle…): unset until their key is first pressed.
  let switches: Partial<Record<KeySwitch, number>> = {};
  const handle = (e: KeyboardEvent) => {
    if (e.type === 'keyup') { keys.delete(e.code); return; }
    if (typing(e)) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) {
      const k = bindings();
      if (e.code === k.flapsDown) flaps = Math.min(FLAP_NOTCHES, flaps + 1);
      if (e.code === k.flapsUp) flaps = Math.max(0, flaps - 1);
      for (const name of KEY_SWITCHES) if (e.code === k[name]) setSwitch(name, 1 - (switches[name] ?? 0));
      onPress(e.code);
    }
    keys.add(e.code);
  };
  const clear = () => keys.clear();
  const axis = (plus: string, minus: string) => Number(keys.has(plus)) - Number(keys.has(minus));
  /** The switches and levers the keys hold, if any. */
  function aux(k: KeyBindings): { aux?: Partial<Record<AuxName, number>> } {
    const out: Partial<Record<AuxName, number>> = { ...switches };
    if (flaps) out.flaps = flaps / FLAP_NOTCHES;
    if (keys.has(k.brake)) out.brake = 1;
    if (keys.has(k.rescue)) out.rescue = 1; // held: back to level
    const trim = axis(k.trimNoseUp, k.trimNoseDown); // held: the trim moves that way
    if (trim) out.trim = trim;
    // Held: the view turns that way (core look.ts).
    const side = axis(k.lookRight, k.lookLeft), up = axis(k.lookUp, k.lookDown);
    if (side) out.lookSide = side;
    if (up) out.lookUp = up;
    return Object.keys(out).length ? { aux: out } : {};
  }

  window.addEventListener('keydown', handle);
  window.addEventListener('keyup', handle);
  window.addEventListener('blur', clear);

  function setSwitch(name: KeySwitch, value: number) {
    switches = { ...switches, [name]: value };
  }
  const source = {
    setSwitch,
    read(dt: number): Controls {
      const k = bindings();
      const r = rates();
      throttle = stepKeyThrottle(throttle, axis(k.throttleUp, k.throttleDown), r.throttle, dt, sprung());
      return {
        roll: ramp.read('roll', axis(k.rollRight, k.rollLeft), dt, r.roll),
        pitch: ramp.read('pitch', axis(k.noseUp, k.noseDown), dt, r.pitch),
        yaw: ramp.read('yaw', axis(k.yawRight, k.yawLeft), dt, r.yaw),
        throttle,
        ...aux(k),
      };
    },
    reset() { throttle = 0; flaps = 0; switches = {}; },
    dispose() {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('keyup', handle);
      window.removeEventListener('blur', clear);
    },
  } satisfies InputSource & { setSwitch: typeof setSwitch };
  return source;
}
