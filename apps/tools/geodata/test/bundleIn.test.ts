import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PlaceIndex } from '../src/place/manifest.ts';
import type { PlaceSettings } from '../src/place/settings.ts';

// A rebuild writes bundleIn from the settings, so the settings in Git must say what the
// places the game ships say, or the next build drops a place from a package.
test('each place the game ships has the same bundleIn in its settings', () => {
  const index = JSON.parse(readFileSync(new URL('../../../web/public/places/index.json', import.meta.url), 'utf8')) as PlaceIndex;
  assert.ok(index.places.length > 0);
  for (const p of index.places) {
    const s = JSON.parse(readFileSync(new URL(`../place-settings/${p.slug}.json`, import.meta.url), 'utf8')) as PlaceSettings;
    assert.deepEqual(s.bundleIn ?? [], p.bundleIn, p.slug);
  }
});
