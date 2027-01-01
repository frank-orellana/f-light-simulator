import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { Scene } from '@babylonjs/core/scene.js';
import { shareShaders, withoutUnused } from '../src/render/sameShaders.ts';

/** A triangle whose indices need 16 bits, or 32. */
function triangle(scene: Scene, material: StandardMaterial, points: number) {
  const mesh = new Mesh('triangle', scene), data = new VertexData();
  data.positions = new Float32Array(3 * points);
  data.indices = [0, 1, points - 1];
  data.applyToMesh(mesh);
  mesh.material = material;
  return mesh;
}

test('meshes with few and with many points share their shader', () => {
  const engine = new NullEngine();
  shareShaders(engine);
  const scene = new Scene(engine), material = new StandardMaterial('same', scene);
  const few = triangle(scene, material, 3), many = triangle(scene, material, 70000);
  for (const mesh of [few, many]) material.isReadyForSubMesh(mesh, mesh.subMeshes[0]);
  assert.ok(few.subMeshes[0].effect);
  assert.equal(few.subMeshes[0].effect, many.subMeshes[0].effect);
  engine.dispose();
});

test('a shader that fetches its own vertices keeps what it is told of them', () => {
  const own = '#define USE_VERTEX_PULLING\n#define VERTEX_PULLING_INDEX_BUFFER_32BITS\n#define A\n';
  assert.equal(withoutUnused(own), own);
  assert.equal(withoutUnused('#define VERTEX_PULLING_INDEX_BUFFER_32BITS\n#define A\n'), '#define A\n');
});
