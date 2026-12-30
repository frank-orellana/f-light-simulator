// The box around a tile's copies is worked out here, not by Babylon, which takes several times as long: it has to be the very same.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

// The game's own imports leave Babylon's .js out, which Vite adds and Node does not.
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { freezeStill, instances } = await import('../src/render/tiles.ts');

let seed = 1;
const random = (low: number, high: number) => { seed = (seed * 48271) % 2147483647; return low + seed / 2147483647 * (high - low); };
const placed = (count: number) => Float32Array.from(Array.from({ length: count }, () => [...Matrix.Compose(
  new Vector3(random(0.2, 9), random(0.2, 30), random(-9, 9)), Quaternion.RotationYawPitchRoll(random(-4, 4), random(-4, 4), random(-4, 4)),
  new Vector3(random(-20000, 20000), random(-50, 3000), random(-20000, 20000)),
).m]).flat());
const box = (mesh: Mesh) => {
  const { minimum, maximum, boundingBox: b, boundingSphere: s } = mesh.getBoundingInfo();
  return [minimum, maximum, b.minimumWorld, b.maximumWorld, b.center, b.extendSizeWorld, s.centerWorld, ...b.vectorsWorld].flatMap((v) => v.asArray()).concat(s.radius, s.radiusWorld);
};

test('the box around copies is the one that Babylon finds, now and when they move', () => {
  const scene = new Scene(new NullEngine());
  const shapes = [
    () => MeshBuilder.CreateBox('a', { width: 1, height: 3, depth: 0.2 }, scene),
    () => { const m = MeshBuilder.CreatePlane('b', { size: 1.3 }, scene); m.bakeTransformIntoVertices(Matrix.Translation(0.21, 0.5, -0.07)); return m; },
  ];
  for (const make of shapes) {
    for (const count of [1, 2, 7, 400]) {
      const ours = make(), theirs = make(), at = placed(count);
      instances(ours, at);
      theirs.thinInstanceSetBuffer('matrix', at, 16, true);
      assert.equal(ours.thinInstanceCount, count);
      assert.deepEqual(box(ours), box(theirs));
      for (const mesh of [ours, theirs]) { mesh.position.set(500, 20, -300); mesh.computeWorldMatrix(true); }
      assert.deepEqual(box(ours), box(theirs), 'moved');
      const other = placed(3);
      instances(ours, other);
      theirs.thinInstanceSetBuffer('matrix', other, 16, true);
      assert.deepEqual(box(ours), box(theirs), 'other copies in the same mesh');
      for (const mesh of [ours, theirs]) freezeStill(mesh);
      assert.deepEqual(box(ours), box(theirs), 'frozen');
    }
  }
});

test('copies through a matrix that is not a plain one keep Babylon\'s box', () => {
  const scene = new Scene(new NullEngine()), at = placed(5);
  at[3] = 0.001;
  const ours = MeshBuilder.CreateBox('a', {}, scene), theirs = MeshBuilder.CreateBox('a', {}, scene);
  instances(ours, at);
  theirs.thinInstanceSetBuffer('matrix', at, 16, true);
  assert.deepEqual(box(ours), box(theirs));
});
