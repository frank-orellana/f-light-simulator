// The trees a camera can see, out of all tiles of a batch (treeBatch.ts), gathered into buffers of their own. A tile goes to the GPU whole, and
// two in three of the trees sent from over a wood were out of the picture or of their level's range: the shader dropped them one by one,
// and on a cheap phone that was a quarter of what the trees cost (docs/PERFORMANCE.md, "Trees sent for nothing").
// So few draws too, one or two for all tiles, and all trees from near to far, not only those within a tile (treeOrder.ts).
//
// Gathered a little wider than the picture, so that it holds until the eye has moved or turned some: in flight every tenth frame or so.
import '@babylonjs/core/Engines/Extensions/engine.dynamicBuffer';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { setBatched } from './batch';
import { copyOf } from './tiles';
import { cellsOf, type Box } from './treeCells';
import { repaints } from './treeOrder';

/** How far the eye may move, m, and a side of the picture turn, rad, before they are gathered again. */
const MOVED = 8, TURNED = 0.05;
/** With more trees in the tiles and cells in sight than this, going through them costs the script more than the GPU wins: drawn by tiles. */
const MOST = 8000;
/** No part of a tree's pictures is farther from its foot than this many times its height (distanceFade.ts). */
const WIDE = 1.6;

/** What is asked of a tile of the batch. reach: from its middle x, y, z, m, squared. */
export interface GatherTile extends Box { mesh: Mesh; reach: number; x: number; y: number; z: number }
/** Some of them, drawn together: the first count of the mesh's copies, which are where matrices says. plain: TreeHost's Run. */
export interface Gathered { mesh: Mesh; count: number; plain: boolean; matrices: Float32Array }

/** How far each tree found is, cm, with its number behind that: numbers sort far quicker than with a function. */
const keys = new Float64Array(MOST), AFTER = 2 ** 13;
/** Where each is: in which tile of those gone through, and at what place there. */
const tileOf = new Uint16Array(MOST), treeOf = new Uint32Array(MOST);
/** Those tiles, and their trees' places and tints: kept only while gathering. */
const places: Float32Array[] = [], tints: Float32Array[] = [], worlds: Mesh[] = [];

/** One camera's. near and far: between which distances the material draws, m. plainFrom: m from which trees have the plainer shape, if it has one. */
export function createTreeGather(name: string, like: Mesh, near: number, far: number, plainFrom: number) {
  const parts: (Gathered & { colours: Float32Array })[] = [];
  const hasPlain = like.getTotalIndices() > like.subMeshes[0].indexCount;
  /** The eye when they were gathered, then which way the picture's sides faced. */
  const was = new Float64Array(3 + 3 * 6);
  let holds = false, all = false, painted = -1;
  /** The tiles shown then. Which, not how many: the world's trees change levels with nobody told (worldTrees.ts), one off as another comes on. */
  const shown: Mesh[] = [];

  function part(i: number, count: number) {
    let p = parts[i];
    if (!p) {
      const mesh = copyOf(like, `${name} gathered`);
      mesh.freezeWorldMatrix();
      setBatched(mesh);
      parts[i] = p = { mesh, count: 0, plain: i > 0, matrices: new Float32Array(0), colours: new Float32Array(0) };
    }
    if (p.matrices.length < 16 * count) {
      const room = Math.max(256, 2 ** Math.ceil(Math.log2(count)));
      p.mesh.doNotSyncBoundingInfo = true; // nobody asks for its bounds
      p.mesh.thinInstanceSetBuffer('matrix', p.matrices = new Float32Array(16 * room), 16, false);
      p.mesh.thinInstanceSetBuffer('tint', p.colours = new Float32Array(4 * room), 4, false);
    }
    p.count = p.mesh.thinInstanceCount = count;
    return p;
  }

  /** Whether any of a box may be in the picture and the range before they are gathered again. */
  function mayShow(c: Box, { x, y, z }: Vector3, planes: readonly Plane[]) {
    const x0 = c.x0 - x, x1 = c.x1 - x, y0 = c.y0 - y, y1 = c.y1 - y, z0 = c.z0 - z, z1 = c.z1 - z;
    const most = Math.sqrt(Math.max(-x0, x1) ** 2 + Math.max(-y0, y1) ** 2 + Math.max(-z0, z1) ** 2);
    if (most < near || Math.max(x0, -x1, 0) ** 2 + Math.max(y0, -y1, 0) ** 2 + Math.max(z0, -z1, 0) ** 2 > far * far) return false;
    for (const { normal: n, d } of planes) {
      if (n.x * (n.x > 0 ? c.x1 : c.x0) + n.y * (n.y > 0 ? c.y1 : c.y0) + n.z * (n.z > 0 ? c.z1 : c.z0) + d < -MOVED - TURNED * most) return false;
    }
    return true;
  }

  /** Finds those of some of a tile's trees that may show; n: how many there are already. */
  function find(mesh: Mesh, from: number, to: number, n: number, eye: Vector3, planes: readonly Plane[]) {
    const at = mesh.getVertexBuffer('world0')?.getData() as Float32Array | undefined, tint = mesh.getVertexBuffer('tint')?.getData() as Float32Array | undefined;
    if (!at || !tint) return n;
    const { m } = mesh.getWorldMatrix(), list = worlds.length, ex = eye.x - m[12], ey = eye.y - m[13], ez = eye.z - m[14];
    places.push(at);
    tints.push(tint);
    worlds.push(mesh);
    next: for (let i = from, o = 16 * from; i < to; i++, o += 16) {
      const x = at[o + 12] - ex, y = at[o + 13] - ey, z = at[o + 14] - ez, away = Math.sqrt(x * x + y * y + z * z);
      const wide = WIDE * Math.sqrt(at[o + 4] * at[o + 4] + at[o + 5] * at[o + 5] + at[o + 6] * at[o + 6]);
      if (away - wide > far || away + wide < near) continue;
      const spare = -wide - MOVED - TURNED * away;
      for (let p = 0; p < planes.length; p++) {
        const { normal: { x: nx, y: ny, z: nz }, d } = planes[p];
        if (nx * x + ny * y + nz * z + nx * eye.x + ny * eye.y + nz * eye.z + d < spare) continue next;
      }
      keys[n] = Math.round(away * 100) * AFTER + n;
      tileOf[n] = list;
      treeOf[n++] = i;
    }
    return n;
  }

  /** Puts the trees from one in the order to another into a part. */
  function fill(i: number, from: number, to: number) {
    const { mesh, matrices, colours } = part(i, to - from);
    for (let k = from, o = 0, c = 0; k < to; k++) {
      const n = keys[k] % AFTER, list = tileOf[n], tree = treeOf[n];
      const at = places[list], tint = tints[list], { m } = worlds[list].getWorldMatrix();
      for (let f = 16 * tree, end = f + 16; f < end;) matrices[o++] = at[f++];
      matrices[o - 4] += m[12];
      matrices[o - 3] += m[13];
      matrices[o - 2] += m[14];
      for (let f = 4 * tree, end = f + 4; f < end;) colours[c++] = tint[f++];
    }
    if (to === from) return;
    const engine = mesh.getEngine();
    engine.updateDynamicVertexBuffer(mesh.getVertexBuffer('world0')!.getBuffer()!, matrices.subarray(0, 16 * (to - from)));
    engine.updateDynamicVertexBuffer(mesh.getVertexBuffer('tint')!.getBuffer()!, colours.subarray(0, 4 * (to - from)));
  }

  function gather(tiles: readonly GatherTile[], eye: Vector3, planes: readonly Plane[]) {
    places.length = tints.length = worlds.length = 0;
    const seen: [Mesh, number, number][] = [];
    let trees = 0;
    for (const tile of tiles) {
      const { mesh } = tile;
      if (!mesh.isEnabled(false) || !mesh.isVisible) continue;
      if (Math.sqrt((tile.x - eye.x) ** 2 + (tile.y - eye.y) ** 2 + (tile.z - eye.z) ** 2) - MOVED > Math.sqrt(tile.reach) || !mayShow(tile, eye, planes)) continue;
      const cells = cellsOf(mesh);
      if (!cells) seen.push([mesh, 0, mesh.thinInstanceCount]);
      else for (const cell of cells) if (mayShow(cell, eye, planes)) seen.push([mesh, cell.start, cell.start + cell.count]);
    }
    for (const [, from, to] of seen) trees += to - from;
    if (trees > MOST) return false;
    let n = 0;
    for (const [mesh, from, to] of seen) n = find(mesh, from, to, n, eye, planes);
    keys.subarray(0, n).sort();
    let plain = n;
    if (hasPlain) for (const key = plainFrom * 100 * AFTER; plain > 0 && keys[plain - 1] > key;) plain--;
    fill(0, 0, plain);
    if (hasPlain) fill(1, plain, n);
    places.length = tints.length = worlds.length = 0; // none kept that are gone
    return true;
  }

  /** Whether what was gathered may miss a tree that shows now. */
  function isStale(tiles: readonly GatherTile[], eye: Vector3, planes: readonly Plane[]) {
    let on = 0, same = holds && painted === repaints();
    for (const { mesh } of tiles) {
      if (!mesh.isEnabled(false) || !mesh.isVisible) continue;
      if (shown[on] !== mesh) {
        same = false;
        shown[on] = mesh;
      }
      on++;
    }
    if (on !== shown.length) {
      same = false;
      shown.length = on;
    }
    painted = repaints();
    if (!same || (eye.x - was[0]) ** 2 + (eye.y - was[1]) ** 2 + (eye.z - was[2]) ** 2 > MOVED * MOVED) return true;
    for (let p = 0, o = 3; p < planes.length; p++, o += 3) {
      const { x, y, z } = planes[p].normal;
      if ((x - was[o]) ** 2 + (y - was[o + 1]) ** 2 + (z - was[o + 2]) ** 2 > TURNED * TURNED) return true;
    }
    return false;
  }

  return {
    /** Those of these tiles' trees to draw, from near to far; undefined: there are too many, draw the tiles. */
    of(tiles: readonly GatherTile[], eye: Vector3, planes: readonly Plane[]): readonly Gathered[] | undefined {
      if (isStale(tiles, eye, planes)) {
        was[0] = eye.x;
        was[1] = eye.y;
        was[2] = eye.z;
        planes.forEach(({ normal }, p) => { was.set([normal.x, normal.y, normal.z], 3 + 3 * p); });
        all = gather(tiles, eye, planes);
        holds = true;
      }
      return all ? parts : undefined;
    },
    dispose() {
      for (const { mesh } of parts) mesh.dispose(false, false);
      parts.length = shown.length = 0;
      holds = false;
    },
  };
}
