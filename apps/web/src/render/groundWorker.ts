// Works out ground for groundMaker.ts, apart from the game's own thread: a tile held it for 10 ms, a map's own terrain for 0.3 s.
import { workOut, type GroundAnswer, type GroundTask } from './groundMaker';

const port = self as unknown as { onmessage: (event: MessageEvent<GroundTask & { id: number }>) => void; postMessage(answer: { id: number; answer?: GroundAnswer }, moved?: Transferable[]): void };
port.onmessage = ({ data: { id, ...task } }) => {
  try {
    const answer = workOut(task), moved: Transferable[] = [];
    if (answer.tile) moved.push(answer.tile.stood.buffer, ...Object.values(answer.tile.part).map((list) => list.buffer));
    if (answer.terrain) moved.push(...answer.terrain.terrain.chunks.map((c) => c.heights.buffer as ArrayBuffer), ...answer.terrain.blocks.flatMap((b) => [b.positions.buffer, b.normals.buffer, b.indices.buffer] as ArrayBuffer[]));
    port.postMessage({ id, answer }, moved);
  } catch {
    port.postMessage({ id }); // the page tries it, and says what is wrong
  }
};
