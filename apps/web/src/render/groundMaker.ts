// The ground's triangles worked out by a worker (groundWorker.ts), in the order asked for; by the page where there is none.
import { decodeTerrain, type Terrain } from '@f-light/core/terrain';
import { terrainBlocks, type TerrainBlock } from '@f-light/core/terrainMesh';
import { tileGround, type TileGround, type TileShape } from '@f-light/core/tileGround';

/** A world's tile, or a map's own terrain file. */
export interface GroundTask { tile?: TileShape; terrain?: ArrayBuffer }
export interface GroundAnswer { tile?: TileGround; terrain?: { terrain: Terrain; blocks: TerrainBlock[] } }

export function workOut({ tile, terrain: file }: GroundTask): GroundAnswer {
  if (tile) return { tile: tileGround(tile) };
  const terrain = decodeTerrain(file!);
  return { terrain: { terrain, blocks: terrainBlocks(terrain) } };
}

let worker: Worker | undefined, last = 0;
const asked = new Map<number, { task: GroundTask; resolve(answer: GroundAnswer | Promise<GroundAnswer>): void }>();
/** One after the other, the page answering in between. */
const onPage = (task: GroundTask) => new Promise<void>((next) => { setTimeout(next); }).then(() => workOut(task));
/** No worker to be had, or it failed: from now on the page does it. */
function without() {
  worker?.terminate();
  worker = undefined;
  last = -1;
  for (const { task, resolve } of asked.values()) resolve(onPage(task));
  asked.clear();
}
function make(task: GroundTask): Promise<GroundAnswer> {
  if (last >= 0 && !worker) try {
    worker = new Worker(new URL('./groundWorker.ts', import.meta.url), { type: 'module' });
    worker.onerror = without;
    worker.onmessage = ({ data: { id, answer } }: MessageEvent<{ id: number; answer?: GroundAnswer }>) => {
      const one = asked.get(id);
      asked.delete(id);
      one?.resolve(answer ?? onPage(one.task));
    };
  } catch {
    without();
  }
  const by = worker;
  if (!by) return onPage(task);
  return new Promise((resolve) => {
    asked.set(++last, { task, resolve });
    by.postMessage({ ...task, id: last });
  });
}

export const makeTile = async (tile: TileShape) => (await make({ tile })).tile!;
/** A map's own terrain and its blocks; rejected if the file is damaged. */
export const makeTerrain = async (file: ArrayBuffer) => (await make({ terrain: file })).terrain!;
