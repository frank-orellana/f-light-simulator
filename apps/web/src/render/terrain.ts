// The ground from a map's terrain file: its blocks (core terrainMesh.ts), a mesh each.
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '@f-light/core/terrain';
import { FAR_BY, farBlock, terrainBlocks, terrainSteps, type TerrainBlock } from '@f-light/core/terrainMesh';
import type { Hooks } from './batch';
import type { BuildQueue } from './buildQueue';
import { fillGround, pickFar } from './farGround';
import { inSlices } from './slices';

/** The blocks of the terrains made so far: a map is built again when the scenery's detail changes. */
const ready = new WeakMap<Terrain, TerrainBlock[]>();
/** Works out a terrain's blocks a little at a time, before it is drawn. */
export async function prepareTerrain(terrain: Terrain): Promise<void> {
  const blocks = await inSlices(terrainSteps(terrain));
  if (blocks) ready.set(terrain, blocks);
}

/**
 * Its meshes, and what of each to draw for a camera: with every map's own ground exact however far away,
 * it was a third of what the kPad drew (docs/PERFORMANCE.md).
 */
export function terrainMeshes(scene: Scene, terrain: Terrain, material: Material, builds?: BuildQueue): { mesh: Mesh; pick: Hooks['pick'] }[] {
  return (ready.get(terrain) ?? terrainBlocks(terrain)).map((block, i) => {
    const mesh = new Mesh(`terrain${i}`, scene);
    fillGround(mesh, block);
    mesh.position.set(block.x, 0, block.z);
    mesh.material = material;
    mesh.computeWorldMatrix(true);
    return { mesh, pick: pickFar(mesh, FAR_BY[FAR_BY.length - 1], builds, () => farBlock(terrain, i)) };
  });
}
