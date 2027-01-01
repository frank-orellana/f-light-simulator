// Long work in short pieces, so the page draws and answers in between.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';

/** ms of work at a time, the page answering in between: at least, and at most. */
const SLICE = 8, LONGEST_SLICE = 40;
/**
 * A slice's share of what the page last took in between: a whole frame, on a slow phone 75 ms,
 * for which 8 ms at a time made 3 s of planting take 22.
 */
const SLICE_SHARE = 0.5;

/** Takes all the steps now: where nobody would see the frames in between. */
export function atOnce<T>(steps: Generator<unknown, T>): T {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value as T;
  }
}

/**
 * Calls step again and again until it says false, the page answering and drawing in between. Not once a frame: while Firefox's
 * graphics process makes shaders it asks for a frame every 100 ms, and the page would do nothing for half of that.
 */
export function betweenFrames(step: () => boolean) {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    let more = false;
    try { more = step(); } finally { if (more) port2.postMessage(0); else port1.close(); }
  };
  port2.postMessage(0);
}

let underWay = 0;
/** How many such works are not done yet: with some, the scenery is not whole (dev/bench.ts). */
export const slicesUnderWay = () => underWay;

/**
 * Takes the steps a little each frame, each mesh a step made hidden: a map has thousands of
 * tiles, seconds of work on a phone. Nothing, and what was made gone, once stopped() says so.
 */
export async function inSlices<T>(steps: Generator<Mesh | undefined, T>, stopped: () => boolean = () => false): Promise<T | undefined> {
  underWay++;
  try {
    return await sliced(steps, stopped);
  } finally {
    underWay--;
  }
}

async function sliced<T>(steps: Generator<Mesh | undefined, T>, stopped: () => boolean): Promise<T | undefined> {
  const made: Mesh[] = [];
  let until = performance.now() + SLICE;
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (step.value) {
      step.value.setEnabled(false);
      made.push(step.value);
    }
    if (performance.now() < until) continue;
    const left = performance.now();
    await new Promise((r) => setTimeout(r));
    const back = performance.now();
    if (stopped()) {
      for (const mesh of made) mesh.dispose();
      steps.return(undefined as never);
      return undefined;
    }
    until = back + Math.min(LONGEST_SLICE, Math.max(SLICE, (back - left) * SLICE_SHARE));
  }
}
