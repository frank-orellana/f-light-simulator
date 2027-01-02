// The ground from a map's terrain file: its blocks (core terrainMesh.ts), a mesh each.
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '@f-light/core/terrain';
import { FAR_BY, farBlock, terrainBlocks, type TerrainBlock } from '@f-light/core/terrainMesh';
import type { Hooks } from './batch';
import type { BuildQueue } from './buildQueue';
import { pickFar, type FarPart } from './farGround';
import { makeTerrain } from './groundMaker';
import type { GroundPart } from './onGround';
import { createGroundPool } from './pool';

/** The blocks of the terrains made so far: a map is built again when the scenery's detail changes. */
const ready = new WeakMap<Terrain, TerrainBlock[]>();
/** A map's terrain from its file, its blocks worked out too. */
export async function readTerrain(file: ArrayBuffer): Promise<Terrain> {
  const { terrain, blocks } = await makeTerrain(file);
  ready.set(terrain, blocks);
  return terrain;
}

/** A block to lay streets and paving on. top: no lower than its ground. */
export interface TerrainPart extends GroundPart { top: number }

/** The block, and the box it lies in, in 32 bits as its mesh has it. */
function partOf(block: TerrainBlock): TerrainPart {
  const { x, z, positions: p } = block;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, top = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    top = Math.max(top, p[i + 1]);
    z0 = Math.min(z0, p[i + 2]);
    z1 = Math.max(z1, p[i + 2]);
  }
  return { ...block, x0: Math.fround(x0 + x), z0: Math.fround(z0 + z), x1: Math.fround(x1 + x), z1: Math.fround(z1 + z), top };
}

/**
 * A mesh for each of its blocks, in their order, with nothing in it until `make`, which says what of it to draw for a
 * camera: with every map's own ground exact however far away, it was a third of what the kPad drew (docs/PERFORMANCE.md).
 * All in a few buffers, so a few draws.
 */
export function terrainMeshes(scene: Scene, terrain: Terrain, material: Material, builds?: BuildQueue): { mesh: Mesh; part: TerrainPart; make(): Hooks['pick'] }[] {
  const pool = createGroundPool(scene);
  return (ready.get(terrain) ?? terrainBlocks(terrain)).map((block, i) => {
    const mesh = new Mesh(`terrain${i}`, scene);
    mesh.material = material;
    const keep = (_: Mesh, far: FarPart) => {
      const kept = pool.mesh(`terrain${i} far`, material, block.x, block.z, far), [{ indexStart }] = kept.subMeshes;
      scene.removeMesh(kept); // never drawn but by the batch, in place of the other
      mesh.onDisposeObservable.addOnce(() => { kept.dispose(); });
      return far.versions.map((v) => ({ ...v, start: v.start + indexStart, mesh: kept }));
    };
    return { mesh, part: partOf(block), make() {
      pool.mesh(mesh.name, material, block.x, block.z, block, mesh);
      return pickFar(mesh, FAR_BY[FAR_BY.length - 1], builds, () => farBlock(terrain, i), keep);
    } };
  });
}
