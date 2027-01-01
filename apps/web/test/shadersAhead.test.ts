// The flight's shaders are made ready a few milliseconds at a time, with nothing drawn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Scene } from '@babylonjs/core/scene';
import { createShadersAhead } from '../src/render/shadersAhead.ts';

const mesh = (ready: () => boolean, subMeshes = 1) => {
  const it = { asked: 0, subMeshes: Array.from({ length: subMeshes }), isReady: () => { it.asked++; return ready(); } };
  return it;
};

test('every mesh is asked, and the scene only once all of them are ready', () => {
  let compiled = false, scene = 0;
  const meshes = [mesh(() => compiled), mesh(() => true), mesh(() => false, 0)];
  const ahead = createShadersAhead({ meshes, isReady: () => { scene++; return true; } } as unknown as Scene);
  assert.equal(ahead(1000, false), 'waits');
  assert.equal(meshes[1].asked, 1);
  assert.equal(scene, 0);
  compiled = true;
  assert.equal(ahead(1000, false), 'ready');
});

test('it goes on where its time ran out', () => {
  const meshes = [mesh(() => true), mesh(() => true)];
  const ahead = createShadersAhead({ meshes, isReady: () => true } as unknown as Scene);
  assert.equal(ahead(0, false), 'asking');
  assert.equal(meshes[1].asked, 0);
  ahead(0, false);
  assert.deepEqual(meshes.map((m) => m.asked), [1, 1]);
});

test('one that was ready is not asked again, and the scene not while things are still built', () => {
  let scene = 0, whole = false;
  const meshes = [mesh(() => true)];
  const ahead = createShadersAhead({ meshes, isReady: () => { scene++; return whole; } } as unknown as Scene);
  assert.equal(ahead(1000, true), 'waits');
  assert.equal(ahead(1000, true), 'waits');
  assert.deepEqual([meshes[0].asked, scene], [1, 0]);
  assert.equal(ahead(1000, false), 'waits'); // something changed since: all are asked again
  whole = true;
  assert.equal(ahead(1000, false), 'ready');
  assert.deepEqual([meshes[0].asked, scene], [2, 2]);
});
