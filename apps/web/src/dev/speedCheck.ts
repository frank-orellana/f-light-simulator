// Dev only, to check the speed shown (docs/TODO.md): the ground actually covered per second
// of browser time, and how many simulated seconds pass per real one. The sim runs slower than
// real time when frames are longer than App.vue's 0.1 s cap (under 10 fps).

import type { Vec3 } from '@f-light/core/math';

/** Measured over windows of this many real seconds. */
const WINDOW = 2;
/** A jump longer than this in one frame is a reset, not flight, m. */
const JUMP = 50;

export function createSpeedCheck() {
  let last: Vec3 | undefined, started = 0, simStart = 0, path = 0;
  const result = { real: 0, simRate: 0 };
  return {
    result,
    /** Each frame while flying; not running (paused) starts the window again. */
    update(position: Vec3, simTime: number, running: boolean) {
      const now = performance.now() / 1000;
      if (!running || !last) {
        last = [...position];
        started = now;
        simStart = simTime;
        path = 0;
        return result;
      }
      const step = Math.hypot(position[0] - last[0], position[1] - last[1], position[2] - last[2]);
      if (step < JUMP) path += step;
      last = [...position];
      const real = now - started;
      if (real >= WINDOW) {
        result.real = path / real;
        result.simRate = (simTime - simStart) / real;
        started = now;
        simStart = simTime;
        path = 0;
      }
      return result;
    },
  };
}
