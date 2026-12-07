// The on-screen sticks, Mode 2: left = throttle and rudder, right = elevator and aileron.
import { reactive } from 'vue';
import type { InputSource } from './sources';

export interface StickPosition { x: number; y: number } // -1..1, y down

const LEFT_REST = { x: 0, y: -1 }; // throttle stick stays where it is put; starts at idle
const RIGHT_REST = { x: 0, y: 0 };

/** active() says whether the sticks are on screen; hidden sticks give no input. */
export function createTouchSticks(active: () => boolean) {
  /** Positions, written by the VirtualStick components. */
  const sticks = reactive({ left: { ...LEFT_REST }, right: { ...RIGHT_REST } });
  const source: InputSource = {
    read() {
      if (!active()) return null;
      const { left, right } = sticks;
      return { yaw: left.x, throttle: (left.y + 1) / 2, roll: right.x, pitch: 0 - right.y };
    },
    reset() {
      sticks.left = { ...LEFT_REST };
      sticks.right = { ...RIGHT_REST };
    },
  };
  return { sticks, source };
}
