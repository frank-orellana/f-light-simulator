// A tile of trees cut into cells, so that a camera or a shadow map draws those it can see and not the whole tile: a
// streamed one is 1.8 km wide, and with a corner of it in sight all its trees went through the GPU, on phones most
// of what a street full of trees cost. The trees stand in the tile's lists a cell after the other, each cell a range
// of them: no buffer more, and cells side by side go in one draw.
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { boxOfCopies } from './tiles';

/** A cell with more trees than this is cut in two, up to so many times: 4 give 16 cells, 450 m wide in a streamed tile. */
const MOST = 1000, CUTS = 4;

/** The box round some trees with their crowns, in the world. */
export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
/** Which trees of a mesh, and the box round them. */
export interface TreeCell extends Box { mesh: Mesh; start: number; count: number }

/**
 * Puts the trees listed in order cell by cell, cells side by side after one another as far as can be, and gives where each cell
 * ends; at: a tree's place in the tile, 0 to 1 along x (axis 0) and z (1). A step each cut (buildQueue.ts).
 */
export function* cutTrees(order: Uint32Array, at: (tree: number, axis: number) => number): Generator<void, number[]> {
  const ends: number[] = [];
  function* cut(from: number, to: number, x: number, z: number, wide: number, deep: number, cuts: number): Generator<void> {
    if (from === to) return;
    if (to - from <= MOST || cuts === CUTS) return void ends.push(to);
    const axis = cuts % 2, middle = axis ? z + deep / 2 : x + wide / 2;
    let left = from, right = to;
    while (left < right) {
      const tree = order[left];
      if (at(tree, axis) < middle) { left++; continue; }
      order[left] = order[--right];
      order[right] = tree;
    }
    yield;
    if (axis) {
      yield* cut(from, left, x, z, wide, deep / 2, cuts + 1);
      yield* cut(left, to, x, middle, wide, deep / 2, cuts + 1);
    } else {
      yield* cut(from, left, x, z, wide / 2, deep, cuts + 1);
      yield* cut(left, to, middle, z, wide / 2, deep, cuts + 1);
    }
  }
  yield* cut(0, order.length, 0, 0, 1, 1, 0);
  return ends;
}

const cut = new WeakMap<Mesh, readonly TreeCell[]>();
/** The cells of a tile that was cut; undefined: it is drawn whole. */
export const cellsOf = (mesh: Mesh) => cut.get(mesh);

/** While shadows are drawn (sceneryShade.ts): the cells they are drawn of. */
let wanted: ((cell: TreeCell) => boolean) | undefined;
export function drawOnly(want: (cell: TreeCell) => boolean, draw: () => void) {
  wanted = want;
  try { draw(); } finally { wanted = undefined; }
}

/** Has a mesh, its trees in it and frozen where it stands, drawn by the cells that end there; own: a tree's mesh, for its size. */
export function setCells(mesh: Mesh, matrices: Float32Array, ends: readonly number[], own: Mesh) {
  if (ends.length < 2) return;
  const { x, y, z } = mesh.position, cells: TreeCell[] = [], { minimum, maximum } = own.getBoundingInfo();
  let start = 0;
  for (const end of ends) {
    if (end === start) continue;
    const box = boxOfCopies(matrices.subarray(16 * start, 16 * end), minimum, maximum);
    if (!box) return;
    cells.push({ mesh, start, count: end - start, x0: x + box[0], y0: y + box[1], z0: z + box[2], x1: x + box[3], y1: y + box[4], z1: z + box[5] });
    start = end;
  }
  cut.set(mesh, cells);
  // Drawn by Babylon itself: the first of a group in a shadow map.
  mesh._renderWithThinInstances = (_, fillMode, effect, engine) => { mesh.getScene()._activeIndices.addCount(drawCells(mesh, cells, effect, engine as ThinEngine, fillMode), false); };
  mesh.onDisposeObservable.addOnce(() => { for (const cell of cells) release(cell, mesh.getEngine() as ThinEngine); });
}

/** Those of a mesh's cells that are wanted, the ones after one another in one draw: how many corners. */
export function drawCells(mesh: Mesh, cells: readonly TreeCell[], effect: Effect, engine: ThinEngine, fillMode: number) {
  let corners = 0;
  for (let i = 0; i < cells.length; i++) {
    if (wanted && !wanted(cells[i])) continue;
    const first = cells[i];
    let { count } = first;
    while (i + 1 < cells.length && (!wanted || wanted(cells[i + 1]))) count += cells[++i].count;
    corners += drawFrom(mesh, first, count, effect, engine, fillMode);
  }
  return corners;
}

/** What draws a tile's copies from a cell's first on: WebGL has no draw that starts at a later copy. */
interface Later { buffers: Record<string, VertexBuffer>; made: Record<string, WebGLVertexArrayObject> | undefined; of: (DataBuffer | null)[] }
const laters = new WeakMap<TreeCell, Later>();

function release(cell: TreeCell, engine: ThinEngine) {
  const later = laters.get(cell);
  if (!later) return;
  for (const vao of Object.values(later.made ?? {})) engine.releaseVertexArrayObject(vao);
  laters.delete(cell);
}

function laterOf(cell: TreeCell, engine: ThinEngine): Later {
  const buffers = cell.mesh.geometry!.getVertexBuffers()!;
  let later = laters.get(cell), i = 0, same = !!later;
  // Other ones than it was made for: another season's colours, or the browser lost the GPU's memory.
  for (const kind in buffers) if (buffers[kind].getIsInstanced() && later?.of[i++] !== buffers[kind].getBuffer()) same = false;
  if (later && same) return later;
  release(cell, engine);
  later = { buffers: {}, made: engine.getCaps().vertexArrayObject ? {} : undefined, of: [] };
  for (const kind in buffers) {
    const from = buffers[kind];
    if (!from.getIsInstanced()) continue;
    later.of.push(from.getBuffer());
    later.buffers[kind] = new VertexBuffer(engine, from.getWrapperBuffer(), kind, {
      useBytes: true, stride: from.byteStride, offset: from.byteOffset + cell.start * from.byteStride, size: from.getSize(), type: from.type,
      normalized: from.normalized, instanced: true, divisor: from.instanceDivisor,
    });
  }
  laters.set(cell, later);
  return later;
}

/**
 * Draws so many of a tile's copies, from the cell's first on, with their material bound: how many corners.
 * plain: by the plainer shape the mesh has behind its own in its list of corners, if any, for copies small on the screen.
 */
export function drawFrom(mesh: Mesh, cell: TreeCell | undefined, count: number, effect: Effect, engine: ThinEngine, fillMode: number, plain = false) {
  const part = mesh.subMeshes[0], behind = plain ? mesh.getTotalIndices() - part.indexCount : 0, later = cell?.start ? laterOf(cell, engine) : undefined;
  if (fillMode === Constants.MATERIAL_TriangleFillMode) {
    mesh.geometry!._bind(effect, undefined, later?.buffers, later?.made);
    engine.drawElementsType(fillMode, behind ? part.indexCount : part.indexStart, behind || part.indexCount, count);
  } else { // the lines of all of it (the debug view)
    mesh.geometry!._bind(effect, part._getLinesIndexBuffer(mesh.getIndices()!, engine), later?.buffers);
    mesh._draw(part, fillMode, count);
  }
  return (behind || part.indexCount) * count;
}

/** Whether any of a box, a cell's or a whole tile's, is on the seen side of all these planes. */
export function isBoxInFrustum(c: Box, planes: readonly Plane[]) {
  for (const { normal: { x, y, z }, d } of planes) if (x * (x > 0 ? c.x1 : c.x0) + y * (y > 0 ? c.y1 : c.y0) + z * (z > 0 ? c.z1 : c.z0) + d < 0) return false;
  return true;
}
/** Level distance from (x, z) to a cell, m (0 inside it). */
export const cellDistance = (c: TreeCell, x: number, z: number) => {
  const dx = Math.max(c.x0 - x, x - c.x1, 0), dz = Math.max(c.z0 - z, z - c.z1, 0);
  return Math.sqrt(dx * dx + dz * dz);
};
