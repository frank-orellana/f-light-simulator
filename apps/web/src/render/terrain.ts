// The ground from a map's terrain file: its blocks (core terrainMesh.ts), a mesh each.
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Terrain } from '@f-light/core/terrain';
import { terrainBlocks } from '@f-light/core/terrainMesh';

export function terrainMeshes(scene: Scene, terrain: Terrain, material: Material): Mesh[] {
  return terrainBlocks(terrain).map(({ x, z, positions, normals, indices }, i) => {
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
