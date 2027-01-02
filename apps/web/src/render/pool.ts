// The city's walls, or the ground's blocks, in a few buffers of the graphics card, many meshes in each, all placed from one
// origin. A phone's driver works for every change of buffers and of place between two draws (0.13 ms
// a mesh on a BV4900 Pro, five times the draw itself); here batch.ts sends a block's meshes as one call.
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { Material } from '@babylonjs/core/Materials/material';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { WallData } from './houses';

/** A block's corners: as many as 16-bit indices can tell apart. */
const CORNERS = 65536;
/** What a corner has besides its place, `bytes` in all, and how many indices a block has room for. */
interface Layout { bytes: number; indices: number; kinds: readonly { kind: string; offset: number; size: number; type: number }[] }
/** As houses.ts wallMesh has them: its normal, colour and place on its wall. */
const WALLS: Layout = {
  bytes: 16, indices: 4 * CORNERS, kinds: [
    { kind: VertexBuffer.NormalKind, offset: 0, size: 3, type: Constants.BYTE },
    { kind: VertexBuffer.ColorKind, offset: 4, size: 4, type: Constants.UNSIGNED_BYTE },
    { kind: 'wallAt', offset: 8, size: 4, type: Constants.SHORT },
  ],
};
/** The normal in 16 bits: with 8 the light on gentle slopes comes in steps. */
const GROUND: Layout = { bytes: 8, indices: 8 * CORNERS, kinds: [{ kind: VertexBuffer.NormalKind, offset: 0, size: 3, type: Constants.SHORT }] };
/** Meshes farther than this from a block's origin go in another, m: 32-bit numbers are a millimetre apart there. */
const REACH = 12_000;

/** Free room, in order, no two parts of it next to each other. */
export class Room {
  private readonly free: { at: number; size: number }[];
  constructor(size: number) { this.free = [{ at: 0, size }]; }
  /** Where there is room for this many; undefined: nowhere. */
  take(size: number): number | undefined {
    const i = this.free.findIndex((f) => f.size >= size);
    if (i < 0) return undefined;
    const f = this.free[i], { at } = f;
    f.at += size;
    f.size -= size;
    if (!f.size) this.free.splice(i, 1);
    return at;
  }
  give(at: number, size: number) {
    if (!size) return;
    let i = this.free.findIndex((f) => f.at > at);
    if (i < 0) i = this.free.length;
    this.free.splice(i, 0, { at, size });
    const [before, now, after] = [this.free[i - 1], this.free[i], this.free[i + 1]];
    if (after && now.at + now.size === after.at) { now.size += after.size; this.free.splice(i + 1, 1); }
    if (before && before.at + before.size === now.at) { before.size += now.size; this.free.splice(i, 1); }
  }
}

interface Block { x: number; z: number; geometry: Geometry; corners: Room; indices: Room; buffers: DataBuffer[]; index: DataBuffer; wide: boolean }

const pooled = new WeakSet<Geometry>();
/** Whether many meshes are in it, all with the same place. */
export const isPooled = (geometry: Geometry) => pooled.has(geometry);

const multis = new WeakMap<WebGL2RenderingContext, WEBGL_multi_draw | null>();
/** Draws these runs of a geometry's indices, bound already: in one call where the browser has it. Leaves starts in bytes. */
export function drawRuns(engine: ThinEngine, geometry: Geometry, starts: Int32Array, counts: Int32Array, length: number) {
  const gl = engine._gl;
  let multi = multis.get(gl);
  if (multi === undefined) multis.set(gl, multi = gl.getExtension('WEBGL_multi_draw'));
  if (!multi) {
    for (let i = 0; i < length; i++) engine.drawElementsType(Constants.MATERIAL_TriangleFillMode, starts[i], counts[i]);
    return;
  }
  const { is32Bits } = geometry.getIndexBuffer()!;
  for (let i = 0; i < length; i++) starts[i] *= is32Bits ? 4 : 2;
  // As Babylon's own draws do: it holds back the clear of a headset's picture until the first of them, which would wipe this one.
  if (engine._lazyClearPending) engine._lazyClearBeforeDraw();
  engine.applyStates();
  engine._reportDrawCall();
  multi.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 0, is32Bits ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, starts, 0, length);
}

/** origin: where its blocks are placed from; else each from its first mesh. */
function poolOf(scene: Scene, layout: Layout, origin?: { x: number; z: number }) {
  const engine = scene.getEngine() as ThinEngine, gl = engine._gl;
  let blocks: Block[] = [];
  function makeBlock(x: number, z: number, corners: number, indices: number): Block {
    const wide = corners > CORNERS, geometry = new Geometry('pool', scene), buffers: DataBuffer[] = [];
    const make = (bytes: number) => {
      const buffer = new Buffer(engine, engine.createVertexBuffer(corners * bytes), false, bytes, false, false, true);
      buffers.push(buffer.getBuffer()!);
      return buffer;
    };
    // Where they are, apart from the rest, which is needed only for what shows.
    const places = make(12), rest = make(layout.bytes);
    const add = (buffer: Buffer, kind: string, stride: number, offset: number, size: number, type: number, normalized: boolean, last = false) => {
      geometry.setVerticesBuffer(new VertexBuffer(engine, buffer, kind, { stride, offset, size, type, normalized, useBytes: true, takeBufferOwnership: last }), corners);
    };
    add(places, VertexBuffer.PositionKind, 12, 0, 3, Constants.FLOAT, false, true);
    layout.kinds.forEach(({ kind, offset, size, type }, i) => {
      add(rest, kind, layout.bytes, offset, size, type, kind !== 'wallAt', i === layout.kinds.length - 1);
    });
    const index = engine.createIndexBuffer(wide ? new Uint32Array(indices) : new Uint16Array(indices));
    geometry.setIndexBuffer(index, corners, indices, wide);
    pooled.add(geometry);
    const block = { x, z, geometry, corners: new Room(corners), indices: new Room(indices), buffers, index, wide };
    blocks.push(block);
    return block;
  }
  /** A mesh round (x, z), in one of the blocks. others: the layout's bytes of each corner; mesh: one that has nothing yet. */
  return (name: string, material: Material, x: number, z: number, positions: ArrayLike<number>, others: ArrayBufferView, indices: ArrayLike<number>, mesh = new Mesh(name, scene)): Mesh => {
    const n = positions.length / 3, k = indices.length;
    blocks = blocks.filter((b) => !b.geometry.isDisposed()); // the last mesh gone from it
    let block: Block | undefined, at: number | undefined, from: number | undefined;
    for (const b of blocks) {
      if (Math.abs(b.x - x) > REACH || Math.abs(b.z - z) > REACH) continue;
      at = b.corners.take(n);
      if (at === undefined) continue;
      from = b.indices.take(k);
      if (from !== undefined) { block = b; break; }
      b.corners.give(at, n);
    }
    if (!block) {
      const large = n > CORNERS || k > layout.indices, middle = origin ?? { x, z };
      block = makeBlock(middle.x, middle.z, large ? n : CORNERS, large ? k : layout.indices);
      at = block.corners.take(n);
      from = block.indices.take(k);
    }
    const { corners, indices: room, buffers, index, wide, geometry } = block, first = at!, start = from!;
    const low = new Vector3(Infinity, Infinity, Infinity), high = new Vector3(-Infinity, -Infinity, -Infinity), dx = x - block.x, dz = z - block.z;
    const moved = new Float32Array(positions.length);
    for (let i = 0; i < moved.length; i += 3) {
      const px = moved[i] = positions[i] + dx, py = moved[i + 1] = positions[i + 1], pz = moved[i + 2] = positions[i + 2] + dz;
      low.minimizeInPlaceFromFloats(px, py, pz);
      high.maximizeInPlaceFromFloats(px, py, pz);
    }
    engine.updateDynamicVertexBuffer(buffers[0], moved, first * 12);
    engine.updateDynamicVertexBuffer(buffers[1], others, first * layout.bytes);
    const own = wide ? new Uint32Array(k) : new Uint16Array(k);
    for (let i = 0; i < k; i++) own[i] = indices[i] + first;
    // Not where indices are bound to be drawn with: that is part of whatever was drawn last.
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, index.underlyingResource as WebGLBuffer);
    gl.bufferSubData(gl.COPY_WRITE_BUFFER, start * own.BYTES_PER_ELEMENT, own);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);

    geometry.applyToMesh(mesh);
    mesh.position.set(block.x, 0, block.z);
    mesh.material = material;
    const world = mesh.computeWorldMatrix(true);
    mesh.setBoundingInfo(new BoundingInfo(low, high, world));
    mesh.releaseSubMeshes();
    new SubMesh(0, first, n, start, k, mesh, undefined, false).setBoundingInfo(new BoundingInfo(low, high, world));
    mesh.onDisposeObservable.addOnce(() => { corners.give(first, n); room.give(start, k); });
    return mesh;
  };
}

export type Pool = ReturnType<typeof createPool>;
export function createPool(scene: Scene) {
  const add = poolOf(scene, WALLS);
  return {
    /** A mesh of these walls round (x, z); into: one that has nothing yet. */
    mesh(name: string, material: Material, x: number, z: number, { positions, normals, colours, walls, indices }: WallData, into?: Mesh): Mesh {
      const n = positions.length / 3, rest = new Uint32Array(4 * n), four = (data: ArrayBufferView) => new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4);
      const normal = four(normals), colour = four(colours), wall = four(walls);
      for (let i = 0; i < n; i++) { rest[4 * i] = normal[i]; rest[4 * i + 1] = colour[i]; rest[4 * i + 2] = wall[2 * i]; rest[4 * i + 3] = wall[2 * i + 1]; }
      return add(name, material, x, z, positions, rest, indices, into);
    },
  };
}

/** The map's own ground, round its origin. */
export function createGroundPool(scene: Scene) {
  const add = poolOf(scene, GROUND, { x: 0, z: 0 });
  return {
    /** A mesh of this ground round (x, z); into: one that has nothing yet. */
    mesh(name: string, material: Material, x: number, z: number, { positions, normals, indices }: Record<'positions' | 'normals' | 'indices', ArrayLike<number>>, into?: Mesh): Mesh {
      const n = positions.length / 3, rest = new Int16Array(4 * n);
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) rest[4 * i + k] = Math.round(32767 * normals[3 * i + k]);
      return add(name, material, x, z, positions, rest, indices, into);
    },
  };
}
