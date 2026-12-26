// The ground from a map's terrain file: its blocks (core terrainMesh.ts), a mesh each.
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '@f-light/core/terrain';
import { farBlock, terrainBlocks, terrainSteps, type TerrainBlock } from '@f-light/core/terrainMesh';
import type { Hooks } from './batch';
import type { BuildQueue } from './buildQueue';
import { pickFar } from './farGround';
import { inSlices } from './slices';

/** The blocks of the terrains made so far: a map is built again when the scenery's detail changes. */
const ready = new WeakMap<Terrain, TerrainBlock[]>();
/** Works out a terrain's blocks a little at a time, before it is drawn. */
export async function prepareTerrain(terrain: Terrain): Promise<void> {
  const blocks = await inSlices(terrainSteps(terrain));
  if (blocks) ready.set(terrain, blocks);
}

function fill(mesh: Mesh, { positions, normals, indices }: Pick<TerrainBlock, 'positions' | 'normals' | 'indices'>) {
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.applyToMesh(mesh);
}

function joined<T extends Float32Array | Uint32Array>(a: T, b: T): T {
  const all = new (a.constructor as new (length: number) => T)(a.length + b.length);
  all.set(a);
  all.set(b, a.length);
  return all;
}

/**
 * Its meshes. add: puts one in the scene, with what of it to draw for a camera; again once its coarser versions
 * for far away are made, after all else there is to build: with every map's own ground exact, it was
 * a third of what the kPad drew (docs/PERFORMANCE.md).
 */
export function terrainMeshes(scene: Scene, terrain: Terrain, material: Material, builds: BuildQueue | undefined, add: (mesh: Mesh, hooks?: Hooks) => void): Mesh[] {
  return (ready.get(terrain) ?? terrainBlocks(terrain)).map((block, i) => {
    const mesh = new Mesh(`terrain${i}`, scene), corners = block.positions.length / 3, count = block.indices.length;
    fill(mesh, block);
    mesh.position.set(block.x, 0, block.z);
    mesh.material = material;
    builds?.addLast(mesh, function* () {
      if (mesh.isDisposed()) return;
      const far = yield* farBlock(terrain, i);
      if (mesh.isDisposed()) return;
      fill(mesh, {
        positions: joined(block.positions, far.positions), normals: joined(block.normals, far.normals),
        indices: joined(block.indices, far.indices.map((k) => k + corners)),
      });
      mesh.getBoundingInfo().update(mesh.getWorldMatrix()); // by now it is frozen, and its new box where the scene's middle is
      mesh.subMeshes[0].indexCount = count; // the exact ground, for all but the batch
      add(mesh, { pick: pickFar(mesh, far.versions.map((v) => ({ ...v, start: v.start + count }))) });
    });
    return mesh;
  });
}
