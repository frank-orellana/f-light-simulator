// Everything the player can fly with is an input source: keyboard, touch sticks, gamepads
// and radios, and later the mouse or a phone on the same network. All sources in use are
// read every frame and combined, so they work together.
import { InputArbiter, type Controls, type SourceReading } from '@f-light/core/input';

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

/** A set of sources read as one. Per-axis last-moved wins so an idle source never interferes. */
export function createInputs(sources: InputSource[]) {
  const arbiter = new InputArbiter();
  return {
    /** Every source in use, combined per axis (see InputArbiter). */
    read(dt: number): Controls {
      const readings: SourceReading[] = [];
      for (let i = 0; i < sources.length; i++) {
        const c = sources[i].read(dt); // every source, every frame: some keep state as they read
        if (c) readings.push({ id: `s-${i}`, controls: c });
      }
      return arbiter.read(readings);
    },
    /** Whether this source is the active input: the one that last moved a stick. */
    isActive(source: InputSource) {
      const i = sources.indexOf(source);
      return i >= 0 && arbiter.active === `s-${i}`;
    },
    reset() {
      for (const s of sources) s.reset?.();
      arbiter.reset();
    },
    dispose() { for (const s of sources) s.dispose?.(); },
  };
}
