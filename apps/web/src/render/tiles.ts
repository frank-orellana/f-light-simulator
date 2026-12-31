// Thin instances in square tiles, for trees by the thousand (vegetation.ts): each tile is one draw call, a camera skips the tiles out of its sight and
// those beyond reach.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { DataArray } from '@babylonjs/core/types';
import type { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3, type Matrix } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Cells } from '@f-light/core/cells';
import { asBuilt } from './treeOrder';

/** Side of the tiles of houses (houses.ts), in metres. */
export const TILE = 500;

/** Level distance from (x, z) to the nearest part of a mesh's box, m (0 inside it). */
export function levelDistance(mesh: AbstractMesh, x: number, z: number) {
  const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
  // Asked for every tile, some each frame: plain steps, several times faster than Math.hypot.
  const dx = x < min.x ? min.x - x : x > max.x ? x - max.x : 0;
  const dz = z < min.z ? min.z - z : z > max.z ? z - max.z : 0;
  return Math.sqrt(dx * dx + dz * dz);
}

function packed(transforms: readonly Matrix[]) {
  const buffer = new Float32Array(transforms.length * 16);
  transforms.forEach((m, i) => m.copyToArray(buffer, i * 16));
  return buffer;
}

/** Copies of mesh at each transform, drawn in one call. */
export function instances(mesh: Mesh, transforms: readonly Matrix[] | Float32Array) {
  const buffer = transforms instanceof Float32Array ? transforms : packed(transforms);
  if (mesh.rawBoundingInfo) return void mesh.thinInstanceSetBuffer('matrix', buffer, 16, true); // had copies before: Babylon finds their bounds
  const still = mesh.doNotSyncBoundingInfo;
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
  mesh.doNotSyncBoundingInfo = still;
  // Of none of them, Babylon only keeps the mesh's own box, which their bounds are worked out from, now and later.
  mesh.thinInstanceCount = 0;
  mesh.thinInstanceRefreshBoundingInfo();
  mesh.thinInstanceCount = buffer.length / 16;
  const own = (mesh.rawBoundingInfo as BoundingInfo | null)!, low = new Vector3(), high = new Vector3();
  if (!around(buffer, own.minimum, own.maximum, low, high)) return void mesh.thinInstanceRefreshBoundingInfo();
  mesh.getBoundingInfo().reConstruct(low, high);
  mesh._updateBoundingInfo();
}

/**
 * Into low and high, the box around a box's copies, to the last bit the one that Babylon finds by putting all eight corners of each
 * through its matrix: that held a frame for as long as a forest's tile took, 30,000 trees at once. Each of a corner's
 * coordinates is a sum of three products, one per side of the box, so the least sum is that of the least products.
 * False if a matrix is not a plain one (turned, sized and moved).
 */
function around(matrices: Float32Array, min: Vector3, max: Vector3, low: Vector3, high: Vector3) {
  const x0 = min.x, y0 = min.y, z0 = min.z, x1 = max.x, y1 = max.y, z1 = max.z;
  let lowX = Infinity, lowY = Infinity, lowZ = Infinity, highX = -Infinity, highY = -Infinity, highZ = -Infinity;
  for (let i = 0; i < matrices.length; i += 16) {
    if (matrices[i + 3] !== 0 || matrices[i + 7] !== 0 || matrices[i + 11] !== 0 || matrices[i + 15] !== 1) return false;
    const xx = matrices[i], xy = matrices[i + 1], xz = matrices[i + 2], yx = matrices[i + 4], yy = matrices[i + 5], yz = matrices[i + 6];
    const zx = matrices[i + 8], zy = matrices[i + 9], zz = matrices[i + 10], x = matrices[i + 12], y = matrices[i + 13], z = matrices[i + 14];
    const ax = (xx < 0 ? x1 : x0) * xx + (yx < 0 ? y1 : y0) * yx + (zx < 0 ? z1 : z0) * zx + x;
    const ay = (xy < 0 ? x1 : x0) * xy + (yy < 0 ? y1 : y0) * yy + (zy < 0 ? z1 : z0) * zy + y;
    const az = (xz < 0 ? x1 : x0) * xz + (yz < 0 ? y1 : y0) * yz + (zz < 0 ? z1 : z0) * zz + z;
    const bx = (xx < 0 ? x0 : x1) * xx + (yx < 0 ? y0 : y1) * yx + (zx < 0 ? z0 : z1) * zx + x;
    const by = (xy < 0 ? x0 : x1) * xy + (yy < 0 ? y0 : y1) * yy + (zy < 0 ? z0 : z1) * zy + y;
    const bz = (xz < 0 ? x0 : x1) * xz + (yz < 0 ? y0 : y1) * yz + (zz < 0 ? z0 : z1) * zz + z;
    if (ax < lowX) lowX = ax;
    if (ay < lowY) lowY = ay;
    if (az < lowZ) lowZ = az;
    if (bx > highX) highX = bx;
    if (by > highY) highY = by;
    if (bz > highZ) highZ = bz;
  }
  low.set(lowX, lowY, lowZ);
  high.set(highX, highY, highZ);
  return true;
}

/** The box round a box's copies, x y z of its low corner and of its high one; undefined if around can't tell. */
export function boxOfCopies(matrices: Float32Array, min: Vector3, max: Vector3) {
  const low = new Vector3(), high = new Vector3();
  return around(matrices, min, max, low, high) ? [low.x, low.y, low.z, high.x, high.y, high.z] as const : undefined;
}

/**
 * Freezes a mesh where it stands. With thin instances, Babylon would first go through every copy again for the bounds that
 * instances() has just found: a map's trees, frozen together, held a frame for 60 ms on a computer and 250 on a slow one.
 */
export function freezeStill(mesh: Mesh) {
  if (!mesh.hasThinInstances) return void mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = true;
  mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = false;
  mesh._updateBoundingInfo(); // the same bounds, where the mesh now is
}

/**
 * A geometry of its own on the same buffers in the GPU, freed with the last that uses them.
 * With copies (Geometry.copy), a big forest's tiles took 110,000 buffers and crashed phones.
 */
export function shared(source: Geometry, name: string) {
  const scene = source.getScene(), engine = scene.getEngine(), geometry = new Geometry(name, scene);
  for (const kind of source.getVerticesDataKinds()) {
    const from = source.getVertexBuffer(kind)!, data = from.getBuffer()!;
    data.references++;
    const buffer = new Buffer(engine, data, false, from.byteStride, false, false, true);
    // For the bounds, and to make the buffer again if the browser loses the GPU's memory.
    (buffer as unknown as { _data: DataArray | null })._data = from.getData();
    geometry.setVerticesBuffer(new VertexBuffer(engine, buffer, kind, {
      useBytes: true, stride: from.byteStride, offset: from.byteOffset, size: from.getSize(), type: from.type, normalized: from.normalized,
      takeBufferOwnership: true,
    }), source.getTotalVertices());
  }
  const indices = source.getIndexBuffer()!;
  indices.references++;
  geometry.setIndexBuffer(indices, source.getTotalVertices(), source.getTotalIndices(), indices.is32Bits);
  (geometry as unknown as { _indices: unknown })._indices = source.getIndices(); // the same: setIndexBuffer forgets them
  return geometry;
}

/**
 * A mesh with the same material and geometry (its own object: instances are kept in it, and
 * shared, every tile would draw the last's). Not Mesh.clone: it walks every property there is,
 * some 5 ms a tile on a phone, seconds for a map's trees.
 */
export function copyOf(source: Mesh, name: string) {
  const mesh = new Mesh(name, source.getScene());
  shared(source.geometry!, name).applyToMesh(mesh);
  mesh.subMeshes[0].indexCount = source.subMeshes[0].indexCount; // not a plainer shape kept behind it (treeCells.ts, drawFrom)
  mesh.material = source.material;
  mesh.sideOrientation = source.sideOrientation;
  mesh.hasVertexAlpha = source.hasVertexAlpha;
  mesh.alphaIndex = source.alphaIndex;
  mesh.isPickable = source.isPickable;
  mesh.receiveShadows = source.receiveShadows;
  return mesh;
}

/**
 * Every copy's matrix and its colours, one list per look (season): once each, however many tiles of however many levels it is in,
 * which only list the copies' numbers. A matrix and lists of colours per copy and level were 146 MB for a map of 195,000 trees.
 */
export class Copies {
  private readonly matrices: Float32Array;
  private readonly looks: readonly Float32Array[];
  constructor(count: number, looks: number) {
    this.matrices = new Float32Array(16 * count);
    this.looks = Array.from({ length: looks }, () => new Float32Array(4 * count));
  }
  set(i: number, matrix: Matrix, looks: readonly ArrayLike<number>[]) {
    matrix.copyToArray(this.matrices, 16 * i);
    this.looks.forEach((colours, n) => colours.set(looks[n], 4 * i));
  }
  matricesOf(ids: readonly number[]) {
    const { matrices } = this, out = new Float32Array(16 * ids.length);
    for (let n = 0, at = 0; n < ids.length; n++) for (let k = 16 * ids[n], end = k + 16; k < end; k++) out[at++] = matrices[k];
    return out;
  }
  /** Into out, the copies' colours in this look. */
  coloursOf(ids: readonly number[], look: number, out = new Float32Array(4 * ids.length)) {
    const colours = this.looks[look];
    for (let n = 0, at = 0; n < ids.length; n++) for (let k = 4 * ids[n], end = k + 4; k < end; k++) out[at++] = colours[k];
    return out;
  }
}

/** Tiles of side metres, in the order that they are first asked for. */
function squares<T>(side: number, make: (i: number, j: number) => T) {
  const at = new Cells<T>(), all: T[] = [];
  return {
    all,
    /** The one that x, z is in, made if it is not there. */
    of(x: number, z: number) {
      const i = Math.floor(x / side), j = Math.floor(z / side);
      let square = at.get(i, j);
      if (square === undefined) {
        at.set(i, j, square = make(i, j));
        all.push(square);
      }
      return square;
    },
  };
}

/**
 * Copies of one mesh, gathered into tiles of side metres by where they stand: a copy of the
 * mesh per tile, each one draw call, hidden from cameras farther than reach.
 * Their colours, the first look's at first, are in the instance attribute named colour.
 */
export function tiled(source: Mesh, reach: number, side: number, copies: Copies, colour: string) {
  const tiles = squares(side, (i, j) => ({ key: `${i},${j}`, ids: [] as number[] }));
  return {
    /** Copy id stands at x, z. */
    add(x: number, z: number, id: number) { tiles.of(x, z).ids.push(id); },
    /** Makes the tiles' meshes one at a time, for many over several frames: all of them, and what shows look i on them. Then dispose of the source. */
    *steps() {
      const meshes: Mesh[] = [], shows: ((look: number) => void)[] = [];
      for (const { key, ids } of tiles.all) {
        const mesh = copyOf(source, `${source.name}@${key}`);
        instances(mesh, copies.matricesOf(ids));
        if (reach !== Infinity) mesh.addLODLevel(reach + side * 0.71, null);
        const colours = copies.coloursOf(ids, 0);
        mesh.thinInstanceSetBuffer(colour, colours, 4, false);
        shows.push((look) => { copies.coloursOf(ids, look, colours); mesh.thinInstanceBufferUpdated(colour); asBuilt(mesh); });
        meshes.push(mesh);
        yield mesh;
      }
      return { meshes, show: (look: number) => { for (const s of shows) s(look); } };
    },
  };
}

/** Close-up tiles (closeUp) are made this far before they show, m, and dropped this far past it. */
const AHEAD = 125, BEHIND = 250;

/**
 * Tiles of what is only drawn close to the camera or the aircraft, made as either comes near and
 * dropped behind: made for a whole map, they were nine tenths of its forest's memory, nearly all
 * of it never drawn. sources: per kind, the meshes of one copy.
 */
export function closeUp(sources: readonly (readonly Mesh[])[], reach: number, side: number, copies: Copies, colour: string) {
  interface Group { sources: readonly Mesh[]; ids: number[]; meshes: Mesh[] }
  interface Tile { key: string; x: number; z: number; groups: Map<number, Group> }
  const tiles = squares<Tile>(side, (i, j) => ({ key: `${i},${j}`, x: (i + 0.5) * side, z: (j + 0.5) * side, groups: new Map() })), live = new Set<Tile>();
  const templates = [...new Set(sources.flat())];
  // Never drawn, only copied: the scene need not go through them.
  for (const mesh of templates) mesh.getScene().removeMesh(mesh);
  let waiting: { tile: Tile; group: Group }[] = [], look = 0;
  function make({ key }: Tile, group: Group) {
    const matrices = copies.matricesOf(group.ids), colours = copies.coloursOf(group.ids, look);
    for (const source of group.sources) {
      const mesh = copyOf(source, `${source.name}@${key}`);
      instances(mesh, matrices);
      mesh.addLODLevel(reach + side * 0.71, null);
      mesh.thinInstanceSetBuffer(colour, colours, 4, true);
      group.meshes.push(mesh);
    }
    return group.meshes;
  }
  return {
    materials: [...new Set(templates.map((m) => m.material!))],
    /** How far the meshes are drawn, m. */
    reach,
    /** Copy id, of this kind, stands at x, z. */
    add(x: number, z: number, kind: number, id: number) {
      const { groups } = tiles.of(x, z);
      let group = groups.get(kind);
      if (!group) groups.set(kind, group = { sources: sources[kind], ids: [], meshes: [] });
      group.ids.push(id);
    },
    /** With the camera and the aircraft here: makes the tiles that show, drops those far behind, and lists those to make next. */
    move(places: readonly { x: number; z: number }[]) {
      const made: Mesh[] = [], gone: Mesh[] = [], next: { tile: Tile; group: Group; away: number }[] = [];
      for (const tile of tiles.all) {
        // For every tile of the map, some each frame in flight: plain steps, nothing new made (it was 40 KB a frame).
        let away = Infinity;
        for (const p of places) {
          const dx = Math.max(0, Math.abs(p.x - tile.x) - side / 2), dz = Math.max(0, Math.abs(p.z - tile.z) - side / 2);
          away = Math.min(away, Math.sqrt(dx * dx + dz * dz));
        }
        if (away > reach + BEHIND) {
          if (!live.delete(tile)) continue;
          for (const group of tile.groups.values()) {
            for (const mesh of group.meshes) mesh.dispose();
            gone.push(...group.meshes);
            group.meshes = [];
          }
        } else if (away <= reach + AHEAD) {
          live.add(tile);
          for (const group of tile.groups.values()) {
            if (group.meshes.length) continue;
            if (away <= reach + 20) made.push(...make(tile, group));
            else next.push({ tile, group, away });
          }
        }
      }
      waiting = next.sort((a, b) => b.away - a.away);
      return { made, gone };
    },
    /** Makes the nearest of the listed ones. */
    makeNext(): Mesh[] {
      const next = waiting.pop();
      return next ? make(next.tile, next.group) : [];
    },
    /** Shows look i (season). */
    show(i: number) {
      look = i;
      for (const tile of live) {
        for (const { meshes, ids } of tile.groups.values()) {
          if (!meshes.length) continue;
          const colours = copies.coloursOf(ids, i);
          for (const mesh of meshes) {
            mesh.thinInstanceSetBuffer(colour, colours, 4, true);
            asBuilt(mesh);
          }
        }
      }
    },
    /** Not the materials. */
    dispose() {
      for (const tile of live) for (const { meshes } of tile.groups.values()) for (const mesh of meshes) mesh.dispose();
      for (const mesh of templates) mesh.dispose();
      live.clear();
      tiles.all.length = 0;
      waiting = [];
    },
  };
}
export type CloseUp = ReturnType<typeof closeUp>;
