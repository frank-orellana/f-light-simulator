// The ground from a map's terrain file: its blocks (core terrainMesh.ts), a mesh each.
import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '@f-light/core/terrain';
import { FAR_BY, farBlock, terrainBlocks, terrainSteps, type TerrainBlock } from '@f-light/core/terrainMesh';
import type { Hooks } from './batch';
import type { BuildQueue } from './buildQueue';
import { pickFar, type FarPart } from './farGround';
import type { GroundPart } from './onGround';
import { createGroundPool } from './pool';
import { inSlices } from './slices';

/** The blocks of the terrains made so far: a map is built again when the scenery's detail changes. */
const ready = new WeakMap<Terrain, TerrainBlock[]>();
/** Works out a terrain's blocks a little at a time, before it is drawn. */
export async function prepareTerrain(terrain: Terrain): Promise<void> {
  const blocks = await inSlices(terrainSteps(terrain));
  if (blocks) ready.set(terrain, blocks);
}

/** A block to lay streets and paving on. top: no lower than its ground. */
export interface TerrainPart extends GroundPart { top: number }

/**
 * Its meshes, and what of each to draw for a camera: with every map's own ground exact however far away,
 * it was a third of what the kPad drew (docs/PERFORMANCE.md). All in a few buffers, so a few draws. A step each.
 */
export function* terrainMeshes(scene: Scene, terrain: Terrain, material: Material, builds?: BuildQueue): Generator<void, { mesh: Mesh; part: TerrainPart; pick: Hooks['pick'] }[]> {
  const pool = createGroundPool(scene), made: { mesh: Mesh; part: TerrainPart; pick: Hooks['pick'] }[] = [];
  const add = (block: TerrainBlock, i: number) => {
    const mesh = pool.mesh(`terrain${i}`, material, block.x, block.z, block);
    const keep = (_: Mesh, far: FarPart) => {
      const kept = pool.mesh(`terrain${i} far`, material, block.x, block.z, far), [{ indexStart }] = kept.subMeshes;
      scene.removeMesh(kept); // never drawn but by the batch, in place of the other
      mesh.onDisposeObservable.addOnce(() => { kept.dispose(); });
      return far.versions.map((v) => ({ ...v, start: v.start + indexStart, mesh: kept }));
    };
    const { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
    const part = { ...block, x0: low.x, z0: low.z, x1: high.x, z1: high.z, top: high.y };
    made.push({ mesh, part, pick: pickFar(mesh, FAR_BY[FAR_BY.length - 1], builds, () => farBlock(terrain, i), keep) });
  };
  for (const [i, block] of (ready.get(terrain) ?? terrainBlocks(terrain)).entries()) {
    add(block, i);
    yield;
  }
  return made;
}
