// Scenery that streams in is built here, a little each frame: what one frame builds is time it
// does not draw, and all that arrives together (a ring of tiles, and whatever stands on them)
// held a frame for 100 ms and more, seen as a stutter every few seconds of flying.
import type { TerrainChunk } from '@f-light/core/terrain';

/** ms a frame: no further job starts after it, so a frame may take this long and one job more. */
const BUDGET = 2;

export function createBuildQueue() {
  const jobs = new Map<object, () => void>();
  return {
    /** Runs the job in a coming frame; one per key (its tile) waits at a time. */
    add(key: object, job: () => void) { if (!jobs.has(key)) jobs.set(key, job); },
    /** Each frame. */
    run() {
      if (!jobs.size) return;
      const until = performance.now() + BUDGET;
      for (const [key, job] of jobs) {
        jobs.delete(key);
        job();
        if (performance.now() >= until) return;
      }
    },
  };
}
export type BuildQueue = ReturnType<typeof createBuildQueue>;

/** Whether the same ground lies under a tile as when it was built (WorldGround.chunksIn). */
export const sameGround = (a: readonly TerrainChunk[] | undefined, b: readonly TerrainChunk[]) =>
  a?.length === b.length && b.every((chunk) => a.includes(chunk));
