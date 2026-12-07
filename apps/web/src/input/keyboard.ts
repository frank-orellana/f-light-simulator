import type { Controls } from '@f-light/core/input';
import type { KeyBindings } from '@f-light/core/keys';
import type { InputSource } from './sources';

/** Typing in a text field is not flying. */
const typing = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));

/**
 * An input source flying with the player's key bindings; always in use. onPress also gets
 * every key pressed, for the menus and shortcuts (reset, view).
 */
export function createKeyboard(bindings: () => KeyBindings, onPress: (code: string) => void) {
  const keys = new Set<string>();
  let throttle = 0;
  const handle = (e: KeyboardEvent) => {
    if (e.type === 'keyup') { keys.delete(e.code); return; }
    if (typing(e)) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) onPress(e.code);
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
      throttle = Math.max(0, Math.min(1, throttle + axis(k.throttleUp, k.throttleDown) * dt));
      return {
        roll: axis(k.rollRight, k.rollLeft) * 0.6,
        pitch: axis(k.noseUp, k.noseDown) * 0.4,
        yaw: axis(k.yawRight, k.yawLeft),
        throttle,
      };
    },
    reset() { throttle = 0; },
    dispose() {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('keyup', handle);
      window.removeEventListener('blur', clear);
    },
  } satisfies InputSource;
  return source;
}
