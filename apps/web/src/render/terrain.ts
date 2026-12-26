// The ground from a map's terrain file: its blocks (core terrainMesh.ts), a mesh each.
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '@f-light/core/terrain';
import { terrainBlocks, terrainSteps, type TerrainBlock } from '@f-light/core/terrainMesh';
import { inSlices } from './slices';

/** The blocks of the terrains made so far: a map is built again when the scenery's detail changes. */
const ready = new WeakMap<Terrain, TerrainBlock[]>();
/** Works out a terrain's blocks a little at a time, before it is drawn. */
export async function prepareTerrain(terrain: Terrain): Promise<void> {
  const blocks = await inSlices(terrainSteps(terrain));
  if (blocks) ready.set(terrain, blocks);
}

export function terrainMeshes(scene: Scene, terrain: Terrain, material: Material): Mesh[] {
  return (ready.get(terrain) ?? terrainBlocks(terrain)).map(({ x, z, positions, normals, indices }, i) => {
    const mesh = new Mesh(`terrain${i}`, scene);
    const data = new VertexData();
    data.positions = positions;
    data.normals = normals;
    data.indices = indices;
    data.applyToMesh(mesh);
    mesh.position.set(x, 0, z);
    mesh.material = material;
    return mesh;
  });
}
