// Scenery that streams in is built here, a little each frame: what one frame builds is time it
// does not draw, and all that arrives together (a ring of tiles, and whatever stands on them)
// held a frame for 100 ms and more, seen as a stutter every few seconds of flying.
import type { TerrainChunk } from '@f-light/core/terrain';

/**
 * ms a frame: no further job or step of one starts after it, so a frame may take this long and one step more.
 * More the more jobs wait, up to MOST: with the least alone a slow device never caught up, and flew over bare ground.
 */
const LEAST = 2, MOST = 8, A_JOB = 0.2;
/** The same while a loading screen covers the view: no smooth frame is owed, only one now and then for its shaders. In a headset the board that says so stands still only if drawn often. */
const COVERED = { screen: 60, headset: 12 };
/**
 * ms of a frame left free, for what comes between two of them and the last step begun; and what one builds even with less left.
 * A headset's picture is not done with the script: the page waits for the graphics process to have drawn it too, hands
 * it over and is let go by the headset before the next may begin, all in the same frame.
 */
const SPARE = { screen: 4, headset: 7 }, FLOOR = { screen: 1, headset: 0.5 };
/**
 * With as many jobs waiting, or more, the scenery is far behind, and a frame builds for so long even if it is late for it. In a
 * headset every frame was, for a second at a time: it builds less, and the more the nearer it is to that.
 */
const MANY = 120, BEHIND = { screen: MOST, headset: 4 };

/**
 * What a job says that gave the GPU a picture: 5 ms of a laptop's graphics process with Firefox, next to nothing of the page's. 30
 * of them in one frame, in time by the page's clock, held the screen for 0.2 s: so many a frame, unless nobody sees it; the rest of the frame is the ground's.
 */
export const PICTURE = 'picture';
const PICTURES = 2;
/** One more for each so many ms since the frame before, up to MANY_PICTURES: two of a slow phone's long frames left photos that were in waiting for 20 s. */
const A_PICTURE = 8, MANY_PICTURES = 12;

/**
 * How long a frame may build and still be in time for the screen, asked once all else in it is done. Built without
 * a look at that, a good part of the late frames of a flight in a headset were late for it.
 */
export function createFrameRoom() {
  /** ms from frame to frame, near the shortest of late, and what one spends on average without building. */
  let every = 1000 / 60, usual = 0;
  /** dt: ms since the last frame; spent: of this one so far. undefined: it is late whatever is built, as on a slow device. */
  return (dt: number, spent: number, on: keyof typeof SPARE = 'screen'): number | undefined => {
    every += (Math.min(dt, 50) - every) * (dt < every ? 0.05 : 0.01);
    usual += (spent - usual) * 0.05;
    return every - usual < 1 ? undefined : Math.max(FLOOR[on], every - spent - SPARE[on]);
  };
}

/**
 * What builds something. A long one is a generator: it yields every ms or so, and goes on in the same frame
 * or the next. The game goes on meanwhile: after a yield, look whether what is being built is still wanted,
 * and put it in the scene at the end, whole. Its loops belong in functions of their own: right in a generator
 * the same code takes twice as long in Chrome, and three to five times in Firefox.
 */
export type Job = () => void | typeof PICTURE | Generator<void, void>;

interface Begun { key: object; steps: Generator<void, void>; /** From addFar. */ far?: boolean }

let waiting = 0, needed = 0;
/** How many jobs wait for a frame: with some, the scenery is not whole yet (dev/bench.ts). */
export const buildsWaiting = () => waiting;
/** Those that something is missing without: not the last ones, which only make the scene lighter to draw. */
export const buildsNeeded = () => needed;

let keeping = false;
const kept: (() => void)[] = [];
/** Under a loading screen, until all is built: pictureTurn waits. */
export function keepPictures(on: boolean) {
  keeping = on;
  if (!on) for (const go of kept.splice(0)) go();
}
export const picturesKept = () => keeping;
/**
 * For a large picture to be given to the GPU: under a loading screen once the rest is built, else at once. Firefox has the page wait
 * until the graphics process comes to it, and that has the shaders to make first: 1.7 s at Boston, in which the page can build.
 * now: done at once as its turn comes, before anything more is drawn.
 */
export const pictureTurn = (now: () => void) => new Promise<void>((go) => { const turn = () => { now(); go(); }; if (keeping) kept.push(turn); else turn(); });

export function createBuildQueue() {
  const quick = new Map<object, Job>(), jobs = new Map<object, Job>(), ground = new Map<object, Job>(), last = new Map<object, Job>(), far = new Map<object, Job>();
  /** The one begun and not done yet: no other starts before it ends. Of the last ones too, but that waits for all others. */
  let begun: Begun | undefined, begunLast: Begun | undefined;
  /** When a frame last came by. */
  let ran = performance.now();
  const add = (list: Map<object, Job>, key: object, job: Job) => {
    if (list === jobs && far.delete(key)) waiting--; // waited for from now on
    if (list.has(key) || list === far && jobs.has(key) || begun?.key === key || begunLast?.key === key) return;
    list.set(key, job);
    waiting++;
    if (list !== last && list !== far) needed++;
  };
  return {
    /** Runs the job in a coming frame; one per key (its tile) waits, or is under way, at a time. */
    add(key: object, job: Job) { add(jobs, key, job); },
    /** The same, before all of those: ground, which the rest stands on. */
    addGround(key: object, job: Job) { add(ground, key, job); },
    /** Before the ground too: a short step each that shows at once on ground already there, as a photo does. A tile of ground takes as long as 25 of them. Under a loading screen after all of it (pictureTurn). */
    addQuick(key: object, job: Job) { add(quick, key, job); },
    /** As add, but a loading screen does not wait for it: what stands far off and has something in its place until then. In flight it is one of the others, in its turn. */
    addFar(key: object, job: Job) { add(far, key, job); },
    /** After all of those, and halted while there are any: what only makes the scene lighter to draw. */
    addLast(key: object, job: Job) { add(last, key, job); },
    /** Each frame. covered: a loading screen is over the view; room: ms left of the frame (createFrameRoom), none given where it is late anyway; on: what shows it. */
    run(covered = false, room = MOST, on: keyof typeof BEHIND = 'screen') {
      const start = performance.now(), mayGive = Math.max(PICTURES, Math.min(MANY_PICTURES, Math.floor((start - ran) / A_PICTURE)));
      ran = start;
      if (!covered) {
        for (const [key, job] of far) jobs.set(key, job);
        far.clear();
        if (begunLast?.far && !begun) [begun, begunLast] = [begunLast, undefined];
      }
      const needs = quick.size + jobs.size + ground.size, wait = needs + far.size + last.size;
      if (!wait && !begun && !begunLast) return;
      const behind = on === 'headset' || wait > MANY ? BEHIND[on] * Math.min(1, wait / MANY) : 0, most = Math.min(MOST, Math.max(room, behind));
      const until = start + (covered && needs + (begun ? 1 : 0) ? COVERED[on] : Math.min(most, LEAST + A_JOB * wait));
      let pictures = 0;
      try {
        do {
          const now: Begun | undefined = begun ?? (quick.size || jobs.size || ground.size ? undefined : begunLast);
          if (now) {
            let done: boolean | undefined = true; // also when it throws: not tried for ever
            try { ({ done } = now.steps.next()); } finally { if (done) { if (now === begun) begun = undefined; else begunLast = undefined; } }
          } else {
            const pictured = quick.size && (covered ? !ground.size && !jobs.size : pictures < mayGive);
            const list = pictured ? quick : ground.size ? ground : jobs.size ? jobs : quick.size ? undefined : far.size ? far : last;
            const [next] = list ?? [];
            if (!list || !next) break;
            const [key, job] = next;
            list.delete(key);
            const steps = job();
            if (steps === PICTURE) pictures++;
            else if (steps) { if (list === last || list === far) begunLast = { key, steps, far: list === far }; else begun = { key, steps }; }
          }
        } while (performance.now() < until);
      } finally { // a job that failed is not waited for
        needed = quick.size + jobs.size + ground.size + (begun ? 1 : 0);
        waiting = needed + far.size + last.size + (begunLast ? 1 : 0);
      }
    },
  };
}
export type BuildQueue = ReturnType<typeof createBuildQueue>;

/** ms the ground has been as it is before anything is built on it again: tiles come in one finer than the other. */
const STILL = 1500;
export type HeightAt = (x: number, z: number) => number;
/** Whether the ground's tiles are the same ones. */
export const same = (a: readonly TerrainChunk[], b: readonly TerrainChunk[]) => a.length === b.length && b.every((chunk) => a.includes(chunk));

/**
 * What a tile's things were built on: the ground's tiles then (WorldGround.chunksIn), and its height at each
 * place asked for. Other tiles there, finer ones mostly, are no reason to build again: the height is.
 */
export class Footing {
  private ground: readonly TerrainChunk[];
  private next: readonly TerrainChunk[] | undefined;
  private since = 0;
  /** x, z and height of each, so many of them. */
  private places: Float64Array;
  private count = 0;
  /** Asks the ground's height, to build something there. */
  readonly heightAt: HeightAt;

  /** about: how many places will be asked for; more are fine. */
  constructor(ground: readonly TerrainChunk[], heightAt: HeightAt, about = 64) {
    this.ground = ground;
    this.places = new Float64Array(3 * about);
    this.heightAt = (x, z) => {
      const y = heightAt(x, z);
      this.keep(x, z, y);
      return y;
    };
  }

  private keep(x: number, z: number, y: number) {
    const at = 3 * this.count++;
    if (at + 3 > this.places.length) {
      const more = new Float64Array(2 * at + 3);
      more.set(this.places);
      this.places = more;
    }
    this.places[at] = x;
    this.places[at + 1] = z;
    this.places[at + 2] = y;
  }

  /** Whether the ground, now this, is more than `by` metres higher or lower somewhere than built on, and stays so. */
  isLeft(ground: readonly TerrainChunk[], heightAt: HeightAt, by: number, now = performance.now()): boolean {
    if (same(this.ground, ground)) {
      this.next = undefined;
      return false;
    }
    if (!this.next || !same(this.next, ground)) {
      this.next = ground;
      this.since = now;
    }
    if (now - this.since < STILL) return false;
    const { places: p } = this;
    for (let i = 0; i < 3 * this.count; i += 3) if (Math.abs(heightAt(p[i], p[i + 1]) - p[i + 2]) > by) return true;
    this.ground = ground;
    this.next = undefined;
    return false;
  }
}
