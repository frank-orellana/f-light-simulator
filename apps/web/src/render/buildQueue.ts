// Scenery that streams in is built here, a little each frame: what one frame builds is time it
// does not draw, and all that arrives together (a ring of tiles, and whatever stands on them)
// held a frame for 100 ms and more, seen as a stutter every few seconds of flying.
import type { TerrainChunk } from '@f-light/core/terrain';

/** ms a frame: no further job starts after it, so a frame may take this long and one job more. */
const BUDGET = 2;

let waiting = 0;
/** How many jobs wait for a frame: with some, the scenery is not whole yet (dev/bench.ts). */
export const buildsWaiting = () => waiting;

export function createBuildQueue() {
  const jobs = new Map<object, () => void>(), ground = new Map<object, () => void>();
  return {
    /** Runs the job in a coming frame; one per key (its tile) waits at a time. */
    add(key: object, job: () => void) { if (!jobs.has(key)) jobs.set(key, job); },
    /** The same, before all of those: ground, which the rest stands on. */
    addGround(key: object, job: () => void) { if (!ground.has(key)) ground.set(key, job); },
    /** Each frame. */
    run() {
      if (!jobs.size && !ground.size) return;
      const until = performance.now() + BUDGET;
      for (const list of [ground, jobs]) {
        for (const [key, job] of list) {
          list.delete(key);
          job();
          waiting = jobs.size + ground.size;
          if (performance.now() >= until) return;
        }
      }
    },
  };
}
export type BuildQueue = ReturnType<typeof createBuildQueue>;

/** ms the ground has been as it is before anything is built on it again: tiles come in one finer than the other. */
const STILL = 1500;
type HeightAt = (x: number, z: number) => number;
const same = (a: readonly TerrainChunk[], b: readonly TerrainChunk[]) => a.length === b.length && b.every((chunk) => a.includes(chunk));

/**
 * What a tile's things were built on: the ground's tiles then (WorldGround.chunksIn), and its height at each
 * place asked for. Other tiles there, finer ones mostly, are no reason to build again: the height is.
 */
export class Footing {
  private ground: readonly TerrainChunk[];
  private next: readonly TerrainChunk[] | undefined;
  private since = 0;
  /** x, z and height of each. */
  private readonly places: number[] = [];
  /** Asks the ground's height, to build something there. */
  readonly heightAt: HeightAt;

  constructor(ground: readonly TerrainChunk[], heightAt: HeightAt) {
    this.ground = ground;
    this.heightAt = (x, z) => {
      const y = heightAt(x, z);
      this.places.push(x, z, y);
      return y;
    };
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
    for (let i = 0; i < p.length; i += 3) if (Math.abs(heightAt(p[i], p[i + 1]) - p[i + 2]) > by) return true;
    this.ground = ground;
    this.next = undefined;
    return false;
  }
}
