// Shaders asked for before what they draw is there. The world round a place streams in for seconds, and Firefox makes one shader
// at a time, nothing else drawn meanwhile: each new one was a stop of 0.1 to 0.2 s. Asked for at the start, they are made while the
// page builds the field.
import type { Material } from '@babylonjs/core/Materials/material';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

/** As the meshes it will draw: what of them its shader depends on. Another one is made later if this is wrong: no harm but the wait. */
export interface Like { colours?: boolean; uvs?: boolean; shadows?: boolean; copies?: boolean }

const standIns = new WeakMap<Scene, Mesh[]>();

/** A triangle of this material that is never drawn: it only asks for the shader, and keeps it. */
export function standInFor(scene: Scene, material: Material, { colours, uvs, shadows, copies }: Like) {
  const mesh = new Mesh(`ahead ${material.name}`, scene), data = new VertexData();
  data.positions = [0, 0, 0, 0, 0, 1, 1, 0, 0];
  data.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
  data.indices = [0, 1, 2];
  if (colours) data.colors = new Array<number>(12).fill(1);
  if (uvs) data.uvs = [0, 0, 0, 1, 1, 0];
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.receiveShadows = !!shadows;
  if (copies) mesh.thinInstanceSetBuffer('matrix', new Float32Array(Matrix.IdentityReadOnly.asArray()), 16, true);
  mesh.setEnabled(false);
  scene.removeMesh(mesh); // no work for who goes through the meshes
  const list = standIns.get(scene);
  if (list) list.push(mesh); else standIns.set(scene, [mesh]);
}

/** Asks for all of them. */
export function askStandIns(scene: Scene) {
  for (const mesh of standIns.get(scene)?.splice(0) ?? []) mesh.isReady(true);
}

/** What of a mesh its shader depends on. */
const sortOf = (mesh: Mesh) => [mesh.material!.uniqueId, mesh.receiveShadows, mesh.instances.length > 0 || mesh.hasThinInstances, mesh.useVertexColors, mesh.skeleton?.uniqueId, mesh.morphTargetManager?.uniqueId, mesh.getVerticesDataKinds().join()].join('|');
/**
 * Asks for the shaders of all there is, and says whether they are made: one mesh for each sort. Babylon's scene.isReady asks every mesh, and each
 * works out anew what its shader is: 0.6 s of a laptop's Firefox over a city; and no further than the first that waits, so they
 * were made one after the other.
 */
export function shadersReady(scene: Scene): boolean {
  const sorts = new Map<string, Mesh>();
  for (const mesh of scene.meshes) {
    if (!(mesh instanceof Mesh) || !mesh.subMeshes?.length || !mesh.material) continue; // an instance is as its source
    const sort = sortOf(mesh);
    if (!sorts.has(sort)) sorts.set(sort, mesh);
  }
  let ready = true;
  for (const mesh of sorts.values()) if (!mesh.isReady(true)) ready = false;
  return ready;
}
