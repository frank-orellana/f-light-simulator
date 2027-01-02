// What other graphics leave in the scene once they are changed in flight, and what is in sight meanwhile (leftBehind.test.ts: maps).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chosen, count, draw, MAPS, nothingStays, settle, view } from './fakeView.ts';

test('ten times to other graphics and back: the world keeps its trees and houses in every frame, and nothing of the old stays', async () => {
  chosen.scenery = 'low';
  view.setMap(MAPS[1]);
  await settle();
  const { scene } = view, slow = new WeakMap<object, number>(), { now } = performance;
  let frame = 0, late = 0;
  // As on a slow device: each look at the clock is 3 ms on, so a frame has time for a step or two of what is built.
  performance.now = () => now.call(performance) + (late += 3);
  // The tiles reached only at first, before this map was there, to go at the next look at what is near, twice a second.
  for (let i = 0; i < 20; i++) {
    late += 100;
    draw();
  }
  await settle();
  /** A new material's shader takes 20 frames, as a graphics card's compiler does. */
  const made = scene.onNewMaterialAddedObservable.add((material) => {
    const from = frame, ready = material.isReadyForSubMesh;
    slow.set(material, from + 20);
    material.isReadyForSubMesh = function (...args) { return frame > from + 20 && ready.apply(this, args); };
  });
  /** The tiles to be seen of a layer: shown, and with a shader to draw them. */
  const tilesOf = (layer: string) => new Set(scene.meshes.filter((m) => m.name.startsWith(`${layer}@`) && m.isEnabled() && frame > (slow.get(m.material!) ?? -1)).map((m) => m.name.split('@')[1].split('/').slice(0, 3).join('/')));
  // Low has the shortest reach: what it shows, all show.
  const layers = ['worldTrees', 'worldBldg'].map((layer) => ({ layer, tiles: tilesOf(layer) }));
  for (const { layer, tiles } of layers) assert.ok(tiles.size, `${layer}: there is something to lose`);
  const counts: Record<string, number>[] = [], lost: string[] = [];
  for (let round = 0; round < 10; round++) {
    for (const next of ['high', 'low'] as const) {
      chosen.scenery = next;
      for (let i = 0; i < 60; i++, frame++) {
        draw();
        await new Promise((done) => { setTimeout(done); });
        for (const { layer, tiles } of layers) {
          const now = tilesOf(layer), gone = [...tiles].filter((tile) => !now.has(tile)).length;
          if (gone) lost.push(`${layer}, to ${next}, frame ${i}: ${gone} of ${tiles.size} tiles`);
        }
      }
      await settle();
    }
    counts.push(count());
  }
  performance.now = () => now.call(performance) + late; // never back
  scene.onNewMaterialAddedObservable.remove(made);
  assert.deepEqual(lost.slice(0, 5), [], `${lost.length} times a layer's tiles were gone`);
  nothingStays(counts);
});
