// The trees of a tile from near to far. They overlap many deep, and what is behind one already drawn
// costs the GPU nothing; in the order they were planted, a tile's far trees were worked out in full and the
// near ones put over them. In the woods that was a seventh of a phone's GPU. The order goes to the GPU only:
// what the tile keeps stays as it was built.
import '@babylonjs/core/Engines/Extensions/engine.dynamicBuffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { levelDistance } from './tiles';
import type { TreeCell } from './treeCells';

/** m: tiles farther off stay as they were; from farther, a tile's order changes little and hides little. */
export const REACH = 300;
/** m the eye goes before a tile it is in is put in order again, and the share of its distance added to that. */
const MOVED = 12, SHARE = 0.25;
/** ms a frame, and one tile more. */
const BUDGET = 0.4;
/** What an instance has: its place and its colour, and how many numbers each is. */
const KINDS = [['world0', 16], ['tint', 4]] as const;

/** A tile, or a cell of one (treeCells.ts). */
type Part = Mesh | TreeCell;
/** Where the eye was when a part was put in order, by its tile: none, it is as it was built. */
const ordered = new WeakMap<Mesh, Map<Part, { x: number; z: number }>>();
const tileOf = (part: Part) => ('mesh' in part ? part.mesh : part);
/** How far the eye went since, m: along x and along z. */
const moved = (part: Part, x: number, z: number) => {
  const was = ordered.get(tileOf(part))?.get(part);
  return was ? Math.abs(was.x - x) + Math.abs(was.z - z) : Infinity;
};
let room = new Float32Array(16 * 1024), keys = new Float64Array(1024);

/** start: which number of the buffer's the first is. */
const send = (mesh: Mesh, kind: string, data: Float32Array, start = 0) => {
  const buffer = mesh.getVertexBuffer(kind)?.getBuffer();
  if (buffer) mesh.getEngine().updateDynamicVertexBuffer(buffer, data, 4 * start);
};

function order(part: Part, x: number, z: number) {
  const mesh = tileOf(part), first = 'mesh' in part ? part.start : 0, n = 'mesh' in part ? part.count : mesh.thinInstanceCount;
  const places = mesh.getVertexBuffer('world0')?.getData() as Float32Array | undefined, world = mesh.getWorldMatrix().m;
  let parts = ordered.get(mesh);
  if (!parts) ordered.set(mesh, parts = new Map());
  parts.set(part, { x, z });
  if (!places || n < 2) return;
  if (keys.length < n) { keys = new Float64Array(2 * n); room = new Float32Array(32 * n); }
  // How far, in whole dm², with which tree it is behind that: numbers sort far quicker than with a function.
  for (let i = 0, o = 16 * first; i < n; i++, o += 16) keys[i] = Math.round(((places[o + 12] + world[12] - x) ** 2 + (places[o + 14] + world[14] - z) ** 2) * 100) * n + i;
  const sorted = keys.subarray(0, n).sort();
  for (const [kind, size] of KINDS) {
    const data = mesh.getVertexBuffer(kind)?.getData() as Float32Array | undefined;
    if (!data) continue;
    for (let i = 0, o = 0; i < n; i++) for (let from = (first + sorted[i] % n) * size, to = from + size; from < to;) room[o++] = data[from++];
    send(mesh, kind, room.subarray(0, n * size), first * size);
  }
}

let painted = 0;
/** How many times tiles were given other colours: who keeps any of them (treeGather.ts) asks. */
export const repaints = () => painted;

/** To call once a tile's colours were set anew, which are in the order it was built in: so are its places again. */
export function asBuilt(mesh: Mesh) {
  painted++;
  if (!ordered.delete(mesh)) return;
  const places = mesh.getVertexBuffer('world0')?.getData() as Float32Array | undefined;
  if (places) send(mesh, 'world0', places);
}

/** Puts a few of the tiles a camera sees in order each frame, those most in need first. */
export function createTreeOrder(scene: Scene) {
  const waiting: { part: Part; need: number; x: number; z: number }[] = [];
  const each = scene.onBeforeRenderObservable.add(() => {
    if (!waiting.length) return;
    waiting.sort((a, b) => b.need - a.need);
    const until = performance.now() + BUDGET;
    for (const { part, x, z } of waiting) {
      if (tileOf(part).isDisposed() || moved(part, x, z) < MOVED) continue; // asked for by both eyes of a headset
      order(part, x, z);
      if (performance.now() > until) break;
    }
    waiting.length = 0;
  });
  return {
    /** A tile, or a cell of one, is about to be drawn for an eye there, away level metres off. */
    sees(part: Part, { x, z }: { x: number; z: number }, away = levelDistance(tileOf(part), x, z)) {
      const far = moved(part, x, z);
      if (far < MOVED) return;
      const need = far < Infinity ? far / (MOVED + SHARE * away) : 1e6 / (1 + away);
      if (away < REACH && need > 1) waiting.push({ part, need, x, z });
    },
    dispose() { each.remove(); },
  };
}
