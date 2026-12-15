import { mouseStick } from '@f-light/core/mouse';
import type { InputSource } from './sources';

/**
 * Flying with the mouse (core mouse.ts): an input source giving roll and pitch from where the
 * pointer is over the game, while enabled() holds (the setting is on and a flight is under
 * way). A mouse button held down, the pointer gone from the page or a touch pauses it, so
 * dragging the on-screen sticks or pressing a button is not read as flying.
 */
export function createMouse(enabled: () => boolean): InputSource {
  let at: { x: number; y: number } | undefined;
  let held = false;
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    at = { x: e.clientX, y: e.clientY };
    held = e.buttons !== 0;
  };
  const gone = () => { at = undefined; };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerdown', move);
  window.addEventListener('pointerup', move);
  document.documentElement.addEventListener('pointerleave', gone);
  window.addEventListener('blur', gone);
  return {
    read() {
      if (!enabled() || !at || held) return null;
      const { roll, pitch } = mouseStick(at.x, at.y, window.innerWidth, window.innerHeight);
      return { roll, pitch, yaw: 0, throttle: 0 };
    },
    reset() { at = undefined; },
    dispose() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', move);
      window.removeEventListener('pointerup', move);
      document.documentElement.removeEventListener('pointerleave', gone);
      window.removeEventListener('blur', gone);
    },
  };
}
