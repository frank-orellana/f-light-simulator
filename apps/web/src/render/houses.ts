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
  /** How far a pitched roof reaches past the walls, m. */
  eave: number;
  wall: readonly number[];
  roof: readonly number[];
  facade: Facade;
}

/** Roofs this many steps of the depth buffer ahead of the walls whose tops lie in their planes. */
const AHEAD = 8;

/**
 * Draws roofs in front of the walls they rest on: far away a depth step is several centimetres,
 * and a wall's top edge flickered through. (A depth bias as inFront's is for a whole draw call.)
 * The roofs are what has alpha 0 in its colours, which nothing else uses.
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

/** Gathers houses round (x, z) into one mesh, placed there: 32-bit positions stay sharp. */
export class Houses {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colours: number[] = [];
  private readonly walls: number[] = [];
  private readonly indices: number[] = [];
  private readonly x: number;
  private readonly z: number;
  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
  }

  /** Corners' numbers so far: where what is added next begins in the mesh's indices. */
  get count() { return this.indices.length; }

  add(h: House) {
    const tall = h.top - h.foot, rise = h.ridge === undefined ? 0 : h.ridge - h.top;
    this.part(SIDES, h, h.foot + tall / 2, h.width, tall, h.length, h.wall, false);
    if (rise > 0) {
      const drop = h.eave * rise / Math.max(1, h.width / 2); // the slope carried on past the walls
      this.part(SLOPES, h, h.top - drop, h.width + 2 * h.eave, rise + drop, h.length + 2 * h.eave, h.roof, true);
      this.part(GABLES, h, h.top, h.width, rise, h.length, h.wall, false);
    } else this.part(FLAT, h, h.top, h.width, 1, h.length, h.roof, true);
  }

  private part(shape: Shape, h: House, y: number, w: number, tall: number, l: number, colour: readonly number[], roof: boolean) {
    const cos = Math.cos(h.heading), sin = Math.sin(h.heading), { positions: p, walls, colours, normals, indices } = this;
    const red = Math.round(colour[0] * 255), green = Math.round(colour[1] * 255), blue = Math.round(colour[2] * 255), alpha = roof ? 0 : 255;
    for (const face of shape) {
      const first = p.length / 3;
      const [a, b] = face, across = Math.abs(a[2] - b[2]) < 0.5, long = across ? w : l; // the way the wall goes: its first two corners are its foot
      const facade = shape === SIDES ? h.facade : 'plain';
      for (const [u, v, k] of face) {
        const x = u * w, z = k * l;
        p.push(h.x - this.x + x * cos + z * sin, y + v * tall, h.z - this.z - x * sin + z * cos);
        const wall = wallCorner(((across ? u : k) + 0.5) * long, y + v * tall - h.ground, long, h.top - h.ground, facade);
        walls.push(wall[0], wall[1], wall[2], wall[3]);
        colours.push(red, green, blue, alpha);
      }
      // The faces' corners go round so that this product points in: turned about.
      const at = (corner: number, axis: number) => p[3 * (first + corner) + axis] - p[3 * first + axis];
      const nx = at(1, 1) * at(2, 2) - at(1, 2) * at(2, 1), ny = at(1, 2) * at(2, 0) - at(1, 0) * at(2, 2), nz = at(1, 0) * at(2, 1) - at(1, 1) * at(2, 0);
      const size = -127 / (Math.hypot(nx, ny, nz) || 1);
      for (let i = 0; i < face.length; i++) normals.push(Math.round(nx * size), Math.round(ny * size), Math.round(nz * size), 0);
      for (let i = 2; i < face.length; i++) indices.push(first, first + i - 1, first + i);
    }
  }

  mesh(name: string, scene: Scene, material: Material, pool?: Pool) {
    return wallMesh(name, scene, material, this.x, this.z, {
      positions: new Float32Array(this.positions), normals: new Int8Array(this.normals), colours: new Uint8Array(this.colours),
      walls: new Int16Array(this.walls), indices: this.indices,
    }, pool);
  }
}

/** What a mesh of walls and roofs is made of: 3 numbers a corner, then 4 of each of the rest (colours' alpha 0: a roof). */
export interface WallData { positions: Float32Array; normals: Int8Array; colours: Uint8Array; walls: Int16Array; indices: IndicesArray }

export function wallMesh(name: string, scene: Scene, material: Material, x: number, z: number, data: WallData, pool?: Pool) {
  if (pool) return pool.mesh(name, material, x, z, data);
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
