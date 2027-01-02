// What an aircraft leaves in the scene once another is picked (leftBehind.test.ts: maps), and what a start asks of the world.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTiles } from '@f-light/core/startTiles';
import { asked, chosen, count, craft, MAPS, nothingStays, settle, view } from './fakeView.ts';

test('ten times through three aircraft, each from inside too: nothing of them stays', async () => {
  const counts: Record<string, number>[] = [];
  for (let round = 0; round < 10; round++) {
    for (const id of ['whoop', 'tourer', 'cadet']) {
      view.setAircraft(craft(id).look);
      await settle();
      chosen.view = 'cockpit';
      await settle();
      chosen.view = 'chase';
    }
    counts.push(count());
  }
  nothingStays(counts);
});

for (const detail of ['low', 'high', 'ultra'] as const) {
  test(`what a start asks of the world is what the menu downloads ahead of it (${detail})`, async () => {
    chosen.scenery = detail;
    for (const [i, map] of MAPS.entries()) {
      view.setMap(MAPS[1 - i]);
      await settle();
      asked.clear();
      view.setMap(map);
      await settle();
      const ahead = new Set(startTiles(map, 0, 0, detail));
      assert.ok(asked.size > 20);
      // Those of zoom 3 and 6 stand in for ground and photos that are missing, as all photos are here.
      assert.deepEqual([...asked].filter((file) => !ahead.has(file) && !/^(terrain|imagery)\/[36]\//.test(file)).sort(), [], 'asked for by the flight alone: startTiles.ts');
      // Photos finer than those that are missing here, and streets where a map has no sharp photos of its own, are not asked for.
      const kinds = (files: Iterable<string>) => [...new Set([...files].map((file) => file.split('/')[0]))].filter((kind) => kind !== 'streets').sort();
      assert.deepEqual(kinds(ahead), kinds(asked));
    }
  });
}
