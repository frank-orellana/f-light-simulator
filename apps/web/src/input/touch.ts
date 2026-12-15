// The on-screen sticks, laid out by the player's stick mode (Mode 2: left = throttle and
// rudder, right = elevator and aileron), and the flaps buttons for airplanes that have flaps.
import { reactive } from 'vue';
import {
  fromStick, NEUTRAL, sticksFor, type Controls, type StickAxes, type StickMode,
} from '@f-light/core/input';
import { FLAP_NOTCHES } from './keyboard';
import type { InputSource } from './sources';

export interface StickPosition { x: number; y: number } // -1..1, y up

/** Throttle stays where it is put and starts at idle (bottom); other sticks centre. */
const restFor = (axes: StickAxes): StickPosition => ({ x: 0, y: axes.y === 'throttle' ? -1 : 0 });

/**
 * active() says whether the sticks are on screen; hidden sticks give no input.
 * Call source.reset() after the stick mode changes, so the throttle stick starts at idle.
 */
export function createTouchSticks(active: () => boolean, mode: () => StickMode) {
  const [l, r] = sticksFor(mode());
  /** Positions, written by the VirtualStick components. */
  const sticks = reactive({ left: restFor(l), right: restFor(r) });
  /** The flaps lever, in notches, as the keys move it: a button press moves it one. */
  const flaps = reactive({ notch: 0 });
  const stepFlaps = (step: 1 | -1) => { flaps.notch = Math.max(0, Math.min(FLAP_NOTCHES, flaps.notch + step)); };
  const source: InputSource = {
    read() {
      if (!active()) return null;
      const [left, right] = sticksFor(mode());
      return {
        ...NEUTRAL,
        ...fromStick(left, sticks.left.x, sticks.left.y),
        ...fromStick(right, sticks.right.x, sticks.right.y),
        ...(flaps.notch ? { aux: { flaps: flaps.notch / FLAP_NOTCHES } } : {}),
      } as Controls;
    },
    reset() {
      const [left, right] = sticksFor(mode());
      sticks.left = restFor(left);
      sticks.right = restFor(right);
      flaps.notch = 0;
    },
  };
  return { sticks, flaps, stepFlaps, source };
}
