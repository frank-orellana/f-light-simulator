// The trees of a tile from near to far. They overlap many deep, and what is behind one already drawn
// costs the GPU nothing; in the order they were planted, a tile's far trees were worked out in full and the
// near ones put over them. In the woods that was a seventh of a phone's GPU. The order goes to the GPU only:
// what the tile keeps stays as it was built.
import '@babylonjs/core/Engines/Extensions/engine.dynamicBuffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { levelDistance } from './tiles';

/** m: tiles farther off stay as they were; from farther, a tile's order changes little and hides little. */
const REACH = 300;
/** m the eye goes before a tile it is in is put in order again, and the share of its distance added to that. */
const MOVED = 12, SHARE = 0.25;
/** ms a frame, and one tile more. */
const BUDGET = 0.4;
/** What an instance has: its place and its colour, and how many numbers each is. */
const KINDS = [['world0', 16], ['tint', 4]] as const;

/** Where the eye was when a tile was put in order: none, it is as it was built. */
const ordered = new WeakMap<AbstractMesh, { x: number; z: number }>();
/** How far the eye went since, m: along x and along z. */
const moved = (mesh: AbstractMesh, x: number, z: number) => {
  const was = ordered.get(mesh);
  return was ? Math.abs(was.x - x) + Math.abs(was.z - z) : Infinity;
};
let room = new Float32Array(16 * 1024), keys = new Float64Array(1024);

const send = (mesh: Mesh, kind: string, data: Float32Array) => {
  const buffer = mesh.getVertexBuffer(kind)?.getBuffer();
  if (buffer) mesh.getEngine().updateDynamicVertexBuffer(buffer, data);
};

function order(mesh: Mesh, x: number, z: number) {
  const n = mesh.thinInstanceCount, places = mesh.getVertexBuffer('world0')?.getData() as Float32Array | undefined, world = mesh.getWorldMatrix().m;
  ordered.set(mesh, { x, z });
  if (!places || n < 2) return;
  if (keys.length < n) { keys = new Float64Array(2 * n); room = new Float32Array(32 * n); }
  // How far, in whole dm², with which tree it is behind that: numbers sort far quicker than with a function.
  for (let i = 0; i < n; i++) keys[i] = Math.round(((places[16 * i + 12] + world[12] - x) ** 2 + (places[16 * i + 14] + world[14] - z) ** 2) * 100) * n + i;
  const sorted = keys.subarray(0, n).sort();
  for (const [kind, size] of KINDS) {
    const data = mesh.getVertexBuffer(kind)?.getData() as Float32Array | undefined;
    if (!data) continue;
    for (let i = 0, o = 0; i < n; i++) for (let from = (sorted[i] % n) * size, to = from + size; from < to;) room[o++] = data[from++];
    send(mesh, kind, room.subarray(0, n * size));
  }
}

/** To call once a tile's colours were set anew, which are in the order it was built in: so are its places again. */
export function asBuilt(mesh: Mesh) {
  if (!ordered.delete(mesh)) return;
  const places = mesh.getVertexBuffer('world0')?.getData() as Float32Array | undefined;
  if (places) send(mesh, 'world0', places);
}

/** Puts a few of the tiles a camera sees in order each frame, those most in need first. */
export function createTreeOrder(scene: Scene) {
  const waiting: { mesh: Mesh; need: number; x: number; z: number }[] = [];
  const each = scene.onBeforeRenderObservable.add(() => {
    if (!waiting.length) return;
    waiting.sort((a, b) => b.need - a.need);
    const until = performance.now() + BUDGET;
    for (const { mesh, x, z } of waiting) {
      if (mesh.isDisposed() || moved(mesh, x, z) < MOVED) continue; // asked for by both eyes of a headset
      order(mesh, x, z);
      if (performance.now() > until) break;
    }
    waiting.length = 0;
  });
  return {
    /** A tile is about to be drawn for an eye there. */
    sees(mesh: Mesh, { x, z }: { x: number; z: number }) {
      const far = moved(mesh, x, z);
      if (far < MOVED) return;
      const away = levelDistance(mesh, x, z), need = far < Infinity ? far / (MOVED + SHARE * away) : 1e6 / (1 + away);
      if (away < REACH && need > 1) waiting.push({ mesh, need, x, z });
    },
    dispose() { each.remove(); },
  };
}
