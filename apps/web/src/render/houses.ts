// Houses by the thousand: the walls, gables and roofs of all those in a tile in one mesh, one draw
// call (instances took one a part). For the map's own (field.ts) and the streamed world's (worldBuildings.ts).
import type { Pool } from './pool';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { IndicesArray } from '@babylonjs/core/types';
import type { Door } from '@f-light/core/hangars';
import { ARCH_FACES, roofLine, type RoofShape } from '@f-light/core/roofs';
import { drawWalls, wallCorner, type Facade } from './facades';

/** Corners of flat faces, one after another, each wound clockwise from outside; quads or triangles. */
type Shape = readonly (readonly (readonly [number, number, number])[])[];

/** The sides of a unit box round the origin (no top or bottom, so roofs never z-fight walls). */
const SIDES: Shape = [
  [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]],
  [[0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5]],
  [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5]],
  [[0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]],
];
/** A pitched roof's slopes and gable ends: x and z -0.5..0.5, y 0..1, the ridge along z. */
const SLOPES: Shape = [
  [[-0.5, 0, -0.5], [0, 1, -0.5], [0, 1, 0.5], [-0.5, 0, 0.5]],
  [[0.5, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5], [0.5, 0, -0.5]],
];
const GABLES: Shape = [
  [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0, 1, -0.5]],
  [[0.5, 0, 0.5], [-0.5, 0, 0.5], [0, 1, 0.5]],
];
const FLAT: Shape = [[[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]]];

/**
 * The same of a lean-to or an arch: what is above it, and the walls up to it. A lean-to reaches `eave` (m) past its low
 * wall only: at its high one another often begins. An arch comes down to its walls.
 */
function shapeOf(roof: RoofShape, width: number, rise: number, eave: number): { slopes: Shape; ends: Shape } {
  const line = roofLine(roof, width, rise).map(([across, up]) => [across / width, up / rise] as const), last = line[line.length - 1];
  const over = line.slice(1, last[1] ? undefined : -1); // the corners above the eaves
  const past = roof === 'lean' ? eave / width : 0, edge = [[line[0][0] - past, line[0][1] - past] as const, ...line.slice(1)];
  return {
    slopes: edge.slice(1).map(([u, v], i) => [[edge[i][0], edge[i][1], -0.5], [u, v, -0.5], [u, v, 0.5], [edge[i][0], edge[i][1], 0.5]]),
    ends: [
      [[-0.5, 0, -0.5], [0.5, 0, -0.5], ...[...over].reverse().map(([u, v]) => [u, v, -0.5] as const)],
      [[0.5, 0, 0.5], [-0.5, 0, 0.5], ...over.map(([u, v]) => [u, v, 0.5] as const)],
      ...(last[1] ? [[[0.5, 0, -0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5]] as const] : []),
    ],
  };
}

/** How far a door stands out from its wall, m, and how wide each of its leaves is, about: every other one is a little darker. */
const OUT = 0.05, LEAF = 4.5, DARKER = 0.9;

export interface House {
  x: number;
  z: number;
  /** Turned about the vertical axis, rad (core Structure.heading). */
  heading: number;
  width: number;
  length: number;
  /** Heights, m: the walls' foot and top, and the ridge along the length (none: a flat roof). */
  foot: number;
  /** The ground, which windows are counted from: the walls start below it. */
  ground: number;
  top: number;
  ridge?: number;
  /** The shape of a roof with a ridge, where it is not two slopes. */
  shape?: RoofShape;
  /** How far a pitched roof reaches past the walls, m. */
  eave: number;
  wall: readonly number[];
  roof: readonly number[];
  facade: Facade;
  doors?: readonly Door[];
  /** The doors' colour (none: the roof's). */
  door?: readonly number[];
}

/** Roofs this many steps of the depth buffer ahead of the walls whose tops lie in their planes. */
const AHEAD = 8;

/**
 * Draws roofs in front of the walls they rest on: far away a depth step is several centimetres,
 * and a wall's top edge flickered through. (A depth bias as inFront's is for a whole draw call.)
 * Doors are ahead of their walls the same way. They are what has alpha 0 in its colours, which nothing else uses.
 */
class RoofsAhead extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'RoofsAhead', 220, { ROOFS_AHEAD: false });
    this._enable(true);
  }
  override getClassName() { return 'RoofsAhead'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.ROOFS_AHEAD = true; }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    return {
      CUSTOM_VERTEX_MAIN_END: `
#if defined(ROOFS_AHEAD) && defined(VERTEXCOLOR)
  gl_Position.z -= (1.0 - color.a) * ${(AHEAD * 2 / 2 ** 24).toExponential(3)} * gl_Position.w;
#endif`,
    };
  }
}

/** Prepares the material the houses' meshes are drawn with (white: they are coloured by vertex). */
export function houseMaterial(material: StandardMaterial) {
  new RoofsAhead(material);
  drawWalls(material);
  return material;
}

/** The most a part of a house adds: an arch's faces of four corners. */
const CORNERS = 4 * ARCH_FACES, INDICES = 6 * ARCH_FACES;
const moved = <T extends Float64Array | Int8Array | Uint8Array | Int16Array | Uint32Array>(list: T, into: T): T => { into.set(list); return into; };

/** The lists houses are gathered in, kept for the next mesh: they are built as one flies, and growing new ones each time was most of a flight's garbage. */
class Lists {
  // Doubles, as the normals are worked out from them; rounded once, at the end.
  positions = new Float64Array(3 * 1024);
  normals = new Int8Array(4 * 1024);
  colours = new Uint8Array(4 * 1024);
  walls = new Int16Array(4 * 1024);
  indices = new Uint32Array(3 * 1024);

  /** Makes room for one part more. */
  room(corners: number, indices: number) {
    if (3 * (corners + CORNERS) > this.positions.length) {
      const size = 2 * this.normals.length;
      this.positions = moved(this.positions, new Float64Array(2 * this.positions.length));
      this.normals = moved(this.normals, new Int8Array(size));
      this.colours = moved(this.colours, new Uint8Array(size));
      this.walls = moved(this.walls, new Int16Array(size));
    }
    if (indices + INDICES > this.indices.length) this.indices = moved(this.indices, new Uint32Array(2 * this.indices.length));
  }
}
/** Those not in use, a few: a map's own houses are gathered in all their tiles at once (field.ts). */
const idle: Lists[] = [], MOST_IDLE = 4;

/** Gathers houses round (x, z) into one mesh, placed there: 32-bit positions stay sharp. */
export class Houses {
  /** None once its mesh is made: they are another's then. */
  private lists: Lists | undefined = idle.pop() ?? new Lists();
  private corners = 0;
  private used = 0;
  private readonly x: number;
  private readonly z: number;
  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
  }

  /** Corners' numbers so far: where what is added next begins in the mesh's indices. */
  get count() { return this.used; }

  add(h: House) {
    const tall = h.top - h.foot, rise = h.ridge === undefined ? 0 : h.ridge - h.top;
    this.part(SIDES, h, h.foot + tall / 2, h.width, tall, h.length, h.wall, false);
    if (rise > 0 && h.shape) {
      const { slopes, ends } = shapeOf(h.shape, h.width, rise, h.eave);
      this.part(slopes, h, h.top, h.width, rise, h.length + 2 * h.eave, h.roof, true);
      this.part(ends, h, h.top, h.width, rise, h.length, h.wall, false);
    } else if (rise > 0) {
      const drop = h.eave * rise / Math.max(1, h.width / 2); // the slope carried on past the walls
      this.part(SLOPES, h, h.top - drop, h.width + 2 * h.eave, rise + drop, h.length + 2 * h.eave, h.roof, true);
      this.part(GABLES, h, h.top, h.width, rise, h.length, h.wall, false);
    } else this.part(FLAT, h, h.top, h.width, 1, h.length, h.roof, true);
    for (const d of h.doors ?? []) this.door(h, d, h.door ?? h.roof);
  }

  private door(h: House, { side, along, width, height }: Door, colour: readonly number[]) {
    const leaves = Math.max(1, Math.round(width / LEAF)), to = side < 2 ? 1 : -1, end = side % 2 === 0;
    const out = to * ((end ? h.length : h.width) / 2 + OUT), way = end ? -to : to; // from left to right, seen from outside
    const at = (a: number, up: number) => (end ? [a, up, out] as const : [out, up, a] as const);
    for (let i = 0; i < leaves; i++) {
      const a = along + way * width * (i / leaves - 0.5), b = along + way * width * ((i + 1) / leaves - 0.5);
      this.part([[at(a, 0), at(b, 0), at(b, height), at(a, height)]], h, h.ground, 1, 1, 1, i % 2 ? colour.map((c) => c * DARKER) : colour, true);
    }
  }

  private part(shape: Shape, h: House, y: number, w: number, tall: number, l: number, colour: readonly number[], roof: boolean) {
    const lists = this.lists!;
    lists.room(this.corners, this.used);
    const cos = Math.cos(h.heading), sin = Math.sin(h.heading), { positions: p, walls, colours, normals, indices } = lists;
    const red = Math.round(colour[0] * 255), green = Math.round(colour[1] * 255), blue = Math.round(colour[2] * 255), alpha = roof ? 0 : 255;
    for (const face of shape) {
      const first = this.corners, across = Math.abs(face[0][2] - face[1][2]) < 0.5, long = across ? w : l; // the way the wall goes: its first two corners are its foot
      const facade = shape === SIDES ? h.facade : 'plain';
      for (const corner of face) {
        const n = this.corners++, u = corner[0], v = corner[1], k = corner[2], x = u * w, z = k * l;
        p[3 * n] = h.x - this.x + x * cos + z * sin;
        p[3 * n + 1] = y + v * tall;
        p[3 * n + 2] = h.z - this.z - x * sin + z * cos;
        wallCorner(((across ? u : k) + 0.5) * long, y + v * tall - h.ground, long, h.top - h.ground, facade, walls, 4 * n);
        colours[4 * n] = red;
        colours[4 * n + 1] = green;
        colours[4 * n + 2] = blue;
        colours[4 * n + 3] = alpha;
      }
      // The faces' corners go round so that this product points in: turned about.
      const a = 3 * first, b = a + 3, c = a + 6;
      const bx = p[b] - p[a], by = p[b + 1] - p[a + 1], bz = p[b + 2] - p[a + 2], cx = p[c] - p[a], cy = p[c + 1] - p[a + 1], cz = p[c + 2] - p[a + 2];
      const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
      const size = -127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); // not Math.hypot: it makes garbage
      for (let n = 4 * first; n < 4 * this.corners; n += 4) {
        normals[n] = Math.round(nx * size);
        normals[n + 1] = Math.round(ny * size);
        normals[n + 2] = Math.round(nz * size);
        normals[n + 3] = 0;
      }
      for (let n = first + 2; n < this.corners; n++) {
        indices[this.used++] = first;
        indices[this.used++] = n - 1;
        indices[this.used++] = n;
      }
    }
  }

  /** The mesh, with data of its own. Nothing can be added after it. into: one of the pool's that has nothing yet. */
  mesh(name: string, scene: Scene, material: Material, pool?: Pool, into?: Mesh) {
    const n = this.corners, lists = this.lists!, indices = lists.indices.subarray(0, this.used);
    this.lists = undefined;
    const mesh = wallMesh(name, scene, material, this.x, this.z, {
      positions: new Float32Array(lists.positions.subarray(0, 3 * n)), normals: lists.normals.slice(0, 4 * n), colours: lists.colours.slice(0, 4 * n),
      walls: lists.walls.slice(0, 4 * n), indices: n > 65535 ? indices.slice() : new Uint16Array(indices),
    }, pool, into);
    if (idle.length < MOST_IDLE) idle.push(lists);
    return mesh;
  }
}

/** What a mesh of walls and roofs is made of: 3 numbers a corner, then 4 of each of the rest (colours' alpha 0: a roof). */
export interface WallData { positions: Float32Array; normals: Int8Array; colours: Uint8Array; walls: Int16Array; indices: IndicesArray }

export function wallMesh(name: string, scene: Scene, material: Material, x: number, z: number, data: WallData, pool?: Pool, into?: Mesh) {
  if (pool) return pool.mesh(name, material, x, z, data, into);
  const mesh = new Mesh(name, scene), engine = scene.getEngine();
  mesh.setVerticesData(VertexBuffer.PositionKind, data.positions);
  // A byte each, a third of the memory.
  const bytes = (kind: string, list: Int8Array | Uint8Array, size: number, type: number) => mesh.setVerticesBuffer(
    new VertexBuffer(engine, list, kind, { stride: 4, size, type, normalized: true, useBytes: true }),
  );
  bytes(VertexBuffer.NormalKind, data.normals, 3, Constants.BYTE);
  bytes(VertexBuffer.ColorKind, data.colours, 4, Constants.UNSIGNED_BYTE);
  mesh.setVerticesBuffer(new VertexBuffer(engine, data.walls, 'wallAt', { stride: 8, size: 4, type: Constants.SHORT, useBytes: true }));
  mesh.setIndices(data.indices);
  mesh.position.set(x, 0, z);
  mesh.material = material;
  return mesh;
}
