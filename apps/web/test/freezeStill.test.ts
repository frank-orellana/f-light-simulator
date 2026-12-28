import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(treeOrder|tiles)$/.test(id) ? `${id}.ts` : id, context) });
const { freezeStill, instances } = await import('../src/render/tiles.ts');

test('a mesh of thin instances frozen in place has the bounds Babylon gives it, with no copy looked at again', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  const made = (freeze: (mesh: ReturnType<typeof CreateBox>) => void) => {
    const mesh = CreateBox('box', { size: 2 }, scene);
    mesh.position.set(100, 0, -50);
    instances(mesh, [Matrix.Translation(-10, 3, 0), Matrix.Translation(20, 0, 40)]);
    let looked = 0;
    const refresh = mesh.thinInstanceRefreshBoundingInfo.bind(mesh);
    mesh.thinInstanceRefreshBoundingInfo = (...args) => { looked++; refresh(...args); };
    freeze(mesh);
    const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
    return { looked, box: [minimumWorld.asArray(), maximumWorld.asArray()] };
  };
  const babylon = made((mesh) => mesh.freezeWorldMatrix()), ours = made(freezeStill);
  assert.deepEqual(ours.box, [[89, -1, -51], [121, 4, -9]]);
  assert.deepEqual(ours.box, babylon.box);
  assert.ok(babylon.looked > 0, 'else this is of no use any more');
  assert.equal(ours.looked, 0);
  engine.dispose();
});
