import { DigitalSticks, type Controls } from '@f-light/core/input';
import type { KeyBindings, KeyRates } from '@f-light/core/keys';
import type { InputSource } from './sources';

/** Typing in a text field is not flying. */
const typing = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));

/** Flap lever positions past up, as on light aircraft: 10°, 20°, 30°. */
const FLAP_NOTCHES = 3;

/**
 * An input source flying with the player's key bindings and rates; always in use. onPress also
 * gets every key pressed, for the menus and shortcuts (reset, view).
 */
export function createKeyboard(bindings: () => KeyBindings, rates: () => KeyRates, onPress: (code: string) => void) {
  const keys = new Set<string>();
  const ramp = new DigitalSticks();
  let throttle = 0;
  let flaps = 0; // in notches: a key press moves the lever one
  const handle = (e: KeyboardEvent) => {
    if (e.type === 'keyup') { keys.delete(e.code); return; }
    if (typing(e)) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) {
      const k = bindings();
      if (e.code === k.flapsDown) flaps = Math.min(FLAP_NOTCHES, flaps + 1);
      if (e.code === k.flapsUp) flaps = Math.max(0, flaps - 1);
      onPress(e.code);
    }
    keys.add(e.code);
  };
  const clear = () => keys.clear();
  const axis = (plus: string, minus: string) => Number(keys.has(plus)) - Number(keys.has(minus));

  window.addEventListener('keydown', handle);
  window.addEventListener('keyup', handle);
  window.addEventListener('blur', clear);

  const source = {
    read(dt: number): Controls {
      const k = bindings();
      const r = rates();
      throttle = Math.max(0, Math.min(1, throttle + axis(k.throttleUp, k.throttleDown) * r.throttle * dt));
      return {
        roll: ramp.read('roll', axis(k.rollRight, k.rollLeft), dt, r.roll),
        pitch: ramp.read('pitch', axis(k.noseUp, k.noseDown), dt, r.pitch),
        yaw: ramp.read('yaw', axis(k.yawRight, k.yawLeft), dt, r.yaw),
        throttle,
        ...((flaps || keys.has(k.brake)) && {
          aux: { ...(flaps && { flaps: flaps / FLAP_NOTCHES }), ...(keys.has(k.brake) && { brake: 1 }) },
        }),
      };
    },
    reset() { throttle = 0; flaps = 0; },
    dispose() {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('keyup', handle);
      window.removeEventListener('blur', clear);
    },
  } satisfies InputSource;
  return source;
}
