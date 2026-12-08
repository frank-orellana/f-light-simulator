// The scenery of a field map (core map.ts): ground with its hills, runway, perimeter fence,
// landmarks and trees. Built once and never moved. Performance: each mesh is a draw call
// per camera, so repeated objects are thin instances of one mesh (one draw call for all),
// and everything is frozen in place.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';

type Paint = (name: string, r: number, g: number, b: number) => StandardMaterial;

/** Ground size and the spacing of its grid, in metres: hills need vertices to bend. */
const GROUND = 5000;
const CELL = 40;
/** Fence posts along the perimeter, this far apart. */
const POST_EVERY = 20;

/** Copies of mesh at each transform, drawn in one call. */
function instances(mesh: Mesh, transforms: Matrix[]) {
  const buffer = new Float32Array(transforms.length * 16);
  transforms.forEach((m, i) => m.copyToArray(buffer, i * 16));
  mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
  mesh.thinInstanceRefreshBoundingInfo(); // culled as a whole: the box must hold them all
}
const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.Identity(), new Vector3(x, y, z));

export function buildField(scene: Scene, map: FieldMap, paint: Paint) {
  const meshes: Mesh[] = [];

  // Ground: flat inside the field, hills beyond (heightAt), lit by recomputed normals.
  const ground = MeshBuilder.CreateGround(
    'ground', { width: GROUND, height: GROUND, subdivisions: GROUND / CELL, updatable: true }, scene,
  );
  const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < positions.length; i += 3) positions[i + 1] = heightAt(map, positions[i], positions[i + 2]);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, ground.getIndices()!, normals);
  ground.updateVerticesData(VertexBuffer.PositionKind, positions);
  ground.updateVerticesData(VertexBuffer.NormalKind, normals);
  ground.refreshBoundingInfo();
  ground.material = paint('grass', 0.25, 0.45, 0.2);
  meshes.push(ground);

  const runway = MeshBuilder.CreateBox('runway', { width: 8, height: 0.02, depth: 120 }, scene);
  runway.position.y = -0.009; // top just above the ground, where the wheels roll
  runway.material = paint('asphalt', 0.3, 0.3, 0.32);
  meshes.push(runway);

  // Poles along the runway give a sense of height and distance.
  const pole = MeshBuilder.CreateBox('pole', { width: 0.4, height: 3, depth: 0.4 }, scene);
  pole.material = paint('pole', 0.9, 0.5, 0.1);
  const poles: Matrix[] = [];
  for (let z = -100; z <= 200; z += 25) poles.push(at(-15, 1.5, z), at(15, 1.5, z));
  instances(pole, poles);
  meshes.push(pole);

  // The perimeter: red and white posts, a tall one at each corner.
  const post = MeshBuilder.CreateBox('fencePost', { width: 0.2, height: 1, depth: 0.2 }, scene);
  post.material = paint('fence', 0.85, 0.2, 0.15);
  const posts: Matrix[] = [];
  const { half } = map;
  for (let s = -half; s < half; s += POST_EVERY) {
    for (const [x, z] of [[s, -half], [half, s], [-s, half], [-half, -s]]) {
      const corner = Math.abs(x) === half && Math.abs(z) === half;
      const h = corner ? 6 : 1.2;
      posts.push(at(x, h / 2, z, 1, h, 1));
    }
  }
  instances(post, posts);
  meshes.push(post);

  // Trees: a trunk and a cone-shaped crown, each scaled to the tree's height.
  const trunk = MeshBuilder.CreateCylinder('trunk', { height: 1, diameter: 0.08, tessellation: 5 }, scene);
  trunk.material = paint('bark', 0.35, 0.24, 0.15);
  const crown = MeshBuilder.CreateCylinder('crown', { height: 1, diameterTop: 0, diameterBottom: 0.45, tessellation: 7 }, scene);
  crown.material = paint('leaves', 0.16, 0.36, 0.14);
  const trunks: Matrix[] = [];
  const crowns: Matrix[] = [];
  for (const t of map.trees) {
    const y = heightAt(map, t.x, t.z);
    trunks.push(at(t.x, y + t.height * 0.2, t.z, t.height, t.height * 0.4, t.height));
    crowns.push(at(t.x, y + t.height * 0.6, t.z, t.height, t.height * 0.8, t.height));
  }
  instances(trunk, trunks);
  instances(crown, crowns);
  meshes.push(trunk, crown);

  for (const mesh of meshes) mesh.freezeWorldMatrix();
}
