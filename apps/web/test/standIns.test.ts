// What a place will draw once it has streamed in finds its shader made.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { askStandIn, standInFor } = await import('../src/render/standIns.ts');

test('a mesh like its stand-in is drawn with the same shader, and the scene does not have the stand-in', () => {
  const scene = new Scene(new NullEngine()), material = new StandardMaterial('deck', scene);
  const made = () => Object.keys((scene.getEngine() as unknown as { _compiledEffects: object })._compiledEffects).length, before = made();
  standInFor(scene, material, { uvs: true });
  assert.deepEqual(scene.meshes, []);
  assert.equal(askStandIn(scene), true);
  assert.equal(askStandIn(scene), false);
  const asked = made(), deck = MeshBuilder.CreateBox('deck', {}, scene);
  deck.material = material;
  assert.ok(asked > before);
  assert.equal(deck.isReady(true), true);
  assert.equal(made(), asked);
});
