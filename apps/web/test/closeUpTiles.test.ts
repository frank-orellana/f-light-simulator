// Near trees are made round the camera only: made for a whole forest, they crashed phones.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

// The game's own imports leave Babylon's .js out, which Vite adds and Node does not.
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { closeUp, Copies } = await import('../src/render/tiles.ts');

test('close-up tiles are made near a place, share one model, and go when left behind', () => {
  const scene = new Scene(new NullEngine());
  const source = MeshBuilder.CreateBox('tree', {}, scene);
  source.material = new StandardMaterial('bark', scene);
  const model = source.geometry!.getVertexBuffer('position')!.getBuffer(), shapes = scene.geometries.length;
  const copies = new Copies(200 * 200, 2), tiles = closeUp([[source]], 150, 125, copies, 'tint');
  let id = 0;
  for (let x = -2500; x < 2500; x += 25) {
    for (let z = -2500; z < 2500; z += 25) {
      copies.set(id, Matrix.Translation(x, 0, z), [[0, 1, 0, 0], [1, 0, 0, 0]]);
      tiles.add(x, z, 0, id++);
    }
  }
  const finish = () => { let n = 0; for (let made = tiles.makeNext(); made.length; made = tiles.makeNext()) n += made.length; return n; };

  const { made, gone } = tiles.move([{ x: 0, z: 0 }]);
  const ahead = finish(), whole = 40 * 40;
  assert.ok(made.length > 0 && ahead > 0 && made.length + ahead < whole / 20, `${made.length} and ${ahead} of ${whole}`);
  assert.equal(gone.length, 0);
  assert.ok(made.every((m) => m.thinInstanceCount === 25 && m.geometry!.getVertexBuffer('position')!.getBuffer() === model));
  assert.equal(tiles.move([{ x: 5, z: 0 }]).made.length, 0, 'made once');

  tiles.show(1);
  assert.equal(tiles.move([{ x: 2000, z: 2000 }]).gone.length, made.length + ahead);
  finish();
  tiles.move([{ x: 0, z: 0 }]);
  assert.equal(finish(), ahead, 'the same again on the way back');

  tiles.dispose();
  assert.equal(scene.geometries.length, shapes - 1);
  assert.equal(scene.meshes.length, 0);
});
