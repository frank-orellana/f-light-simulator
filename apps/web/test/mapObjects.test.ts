// The objects drawn on a map: one that moves leaves the others' meshes as they are.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { MapObjects } from '@f-light/core/props';

registerHooks({ resolve: (id, context, next) => {
  if (/^@babylonjs\/.*(?<!\.js)$/.test(id)) return next(`${id}.js`, context);
  // It reports to the page's telemetry; here an error just fails the test.
  if (id === '../platform/errors') return { url: 'data:text/javascript,export const reportAsyncError = (e) => { throw e; };', shortCircuit: true };
  return next(/^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context);
} });
await import('@f-light/core/model/models');
const { createMapObjects } = await import('../src/render/mapObjects.ts');

test('createMapObjects: only the kind that changed is drawn again, in the same paints', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const drawn = createMapObjects(scene, 'high', (name) => new StandardMaterial(name, scene));
    const file: MapObjects = {
      version: 1, map: 'town',
      objects: [
        { id: 'a', kind: 'kerbWide', position: [0, 0, 0], heading: 0, bend: 0.4 },
        { id: 'b', kind: 'kerbWide', position: [0, 0, 5], heading: 0 },
        { id: 'c', kind: 'pillar', position: [9, 0, 0], heading: 0 },
      ],
      roads: [{ id: 'r', kind: 'kartTrack', points: [{ position: [0, 0, 0] }, { position: [0, 0, 20] }] }],
    };
    const first = drawn.set(file);
    assert.equal(first.removed.length, 0);
    assert.deepEqual(drawn.set(file), { added: [], removed: [] });

    const materials = scene.materials.length;
    const moved = drawn.set({ ...file, objects: file.objects.map((o) => (o.id === 'a' ? { ...o, position: [1, 0, 0] } : o)) });
    assert.ok(moved.added.length && moved.added.every((m) => m.name.startsWith('prop:kerbWide')));
    assert.deepEqual(moved.removed.map((m) => m.name).sort(), moved.added.map((m) => m.name).sort());
    assert.ok(moved.removed.every((m) => m.isDisposed()) && drawn.meshes.every((m) => !m.isDisposed()));
    assert.equal(scene.materials.length, materials);

    assert.equal(drawn.set(undefined).added.length, 0);
    assert.equal(drawn.meshes.length, 0);
    assert.equal(scene.meshes.length, 0);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
