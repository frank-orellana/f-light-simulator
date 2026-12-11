// Everything the player can fly with is an input source: keyboard, touch sticks, gamepads
// and radios, and later the mouse or a phone on the same network. All sources in use are
// read every frame and combined, so they work together.
import { combineInputs, ThrottleArbiter, type Controls } from '@f-light/core/input';

export interface InputSource {
  /**
   * The controls this source gives now, or null when it is not in use (no controller
   * connected, touch sticks hidden). Called every frame, also while paused, so a source
   * can keep its own state current (e.g. what the calibration screen shows).
   */
  read(dt: number): Controls | null;
  /** Back to rest, e.g. when the aircraft is reset: throttle off, sticks centred. */
  reset?(): void;
  /** Removes listeners. */
  dispose?(): void;
}

/** A set of sources read as one. Last-moved throttle wins so an idle source never floors power. */
export function createInputs(sources: InputSource[]) {
  const throttle = new ThrottleArbiter();
  return {
    /** Every source in use, combined (see combineInputs + ThrottleArbiter). */
    read(dt: number): Controls {
      const readings: Controls[] = [];
      const throttles: [string, number][] = [];
      for (let i = 0; i < sources.length; i++) {
        const c = sources[i].read(dt); // every source, every frame: some keep state as they read
        if (c) {
          readings.push(c);
          throttles.push([`s-${i}`, c.throttle]);
        }
      }
      const combined = combineInputs(readings);
      return { ...combined, throttle: throttle.read(throttles) };
    },
    reset() {
      for (const s of sources) s.reset?.();
      throttle.reset();
    },
    dispose() { for (const s of sources) s.dispose?.(); },
  };
}
