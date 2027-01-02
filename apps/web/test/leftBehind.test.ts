// What a map leaves in the scene once another is flown: nothing. The game's own renderer runs here (fakeView.ts). What is counted:
// everything the scene and its engine keep a list of, and who listens to them. In three files, as they take long and run side by side.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chosen, count, MAPS, nothingStays, settle, view } from './fakeView.ts';

for (const detail of ['low', 'ultra'] as const) {
  test(`ten times from one map to the other and back: nothing of them stays (${detail})`, async () => {
    chosen.scenery = detail;
    const counts: Record<string, number>[] = [];
    for (let round = 0; round < 10; round++) {
      for (const map of MAPS) {
        view.setMap(map);
        await settle();
      }
      counts.push(count());
    }
    assert.ok(counts[0].meshes > 50 && counts[0].materials > 10, 'there is something to count');
    nothingStays(counts);
  });
}
