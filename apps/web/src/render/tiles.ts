// Thin instances in square tiles, for scenery by the thousand (houses and trees, field.ts and
// vegetation.ts): each tile is one draw call, a camera skips the tiles out of its sight and
// those beyond reach.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';

/** Side of the tiles of houses and the old trees, in metres. */
export const TILE = 500;

/** Level distance from (x, z) to the nearest part of a mesh's box, m (0 inside it). */
export function levelDistance(mesh: AbstractMesh, x: number, z: number) {
  const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
  // Asked for every tile, some each frame: plain steps, several times faster than Math.hypot.
  const dx = x < min.x ? min.x - x : x > max.x ? x - max.x : 0;
  const dz = z < min.z ? min.z - z : z > max.z ? z - max.z : 0;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Copies of mesh at each transform, drawn in one call. */
export function instances(mesh: Mesh, transforms: readonly Matrix[]) {
  const buffer = new Float32Array(transforms.length * 16);
  transforms.forEach((m, i) => m.copyToArray(buffer, i * 16));
  // Setting the matrix buffer also computes the tile bounds across all instances.
  mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
}

/**
 * A mesh with the same material and a copy of the geometry (instances are kept in the geometry:
 * shared, every tile would draw the last's). Not Mesh.clone: it walks every property there is,
 * some 5 ms a tile on a phone, seconds for a map's trees.
 */
function copyOf(source: Mesh, name: string) {
  const mesh = new Mesh(name, source.getScene());
  source.geometry!.copy(name).applyToMesh(mesh);
  mesh.material = source.material;
  mesh.sideOrientation = source.sideOrientation;
  mesh.hasVertexAlpha = source.hasVertexAlpha;
  mesh.alphaIndex = source.alphaIndex;
  mesh.isPickable = source.isPickable;
  mesh.receiveShadows = source.receiveShadows;
  return mesh;
}

/**
 * Copies of one mesh, gathered into tiles of side metres by where they stand: a copy of the
 * mesh per tile, each one draw call, hidden from cameras farther than reach.
 * Colours: per copy, one list per look (season), the first shown, in the instance
 * attribute named colour ('color' is the one standard materials multiply by).
 */
export function tiled(source: Mesh, reach: number, side = TILE, colour = 'color') {
  const tiles = new Map<string, { matrices: Matrix[]; looks: number[][] }>();
  return {
    add(x: number, z: number, matrix: Matrix, ...looks: number[][]) {
      const key = `${Math.floor(x / side)},${Math.floor(z / side)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = { matrices: [], looks: looks.map(() => []) });
      tile.matrices.push(matrix);
      // Houses supply RGB. Tree tints also carry their atlas index, including zero.
      looks.forEach((c, i) => tile.looks[i].push(c[0], c[1], c[2], c[3] ?? 1));
    },
    /** The tiles' meshes, and what shows look i on all of them. Then dispose of the source. */
    build() {
      const steps = this.steps();
      for (;;) { const step = steps.next(); if (step.done) return step.value; }
    },
    /** The same a tile at a time, each mesh as it is made: for many, over several frames. */
    *steps() {
      const meshes: Mesh[] = [], shows: ((look: number) => void)[] = [];
      for (const [key, { matrices, looks }] of tiles) {
        const mesh = copyOf(source, `${source.name}@${key}`);
        instances(mesh, matrices);
        if (reach !== Infinity) mesh.addLODLevel(reach + side * 0.71, null);
        if (looks.length) {
          const colours = new Float32Array(looks[0]);
          mesh.thinInstanceSetBuffer(colour, colours, 4, false);
          shows.push((look) => { colours.set(looks[look]); mesh.thinInstanceBufferUpdated(colour); });
        }
        meshes.push(mesh);
        yield mesh;
      }
      return { meshes, show: (look: number) => { for (const s of shows) s(look); } };
    },
  };
}
