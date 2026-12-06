import type { Controls } from '@f-light/core/input';

/** Arrows = pitch/roll, A/D = rudder, W/S = throttle. */
export function createKeyboard(onPress: (code: string) => void) {
  const keys = new Set<string>();
  let throttle = 0;
  const handle = (e: KeyboardEvent) => {
    if (e.type === 'keyup') { keys.delete(e.code); return; }
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) onPress(e.code);
    keys.add(e.code);
  };
  const clear = () => keys.clear();
  const axis = (plus: string, minus: string) => Number(keys.has(plus)) - Number(keys.has(minus));

  window.addEventListener('keydown', handle);
  window.addEventListener('keyup', handle);
  window.addEventListener('blur', clear);

  return {
    read(dt: number): Controls {
      throttle = Math.max(0, Math.min(1, throttle + axis('KeyW', 'KeyS') * dt));
      return {
        roll: axis('ArrowRight', 'ArrowLeft') * 0.6,
        pitch: axis('ArrowDown', 'ArrowUp') * 0.4,
        yaw: axis('KeyD', 'KeyA'),
        throttle,
      };
    },
    reset() { throttle = 0; },
    dispose() {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('keyup', handle);
      window.removeEventListener('blur', clear);
    },
  };
}
