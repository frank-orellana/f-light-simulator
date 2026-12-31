// Where flights start: open sky over every place's start spots, and the RC pilot beside the aircraft.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openingViewOf, normalizeViews, findAircraft } from '../src/aircraft.ts';
import { MAPS } from '../src/maps.ts';
import { fieldMapFromManifest, type PlaceManifest } from '../src/place.ts';
import { decodeTrees } from '../src/treeFile.ts';
import { treeGrid } from '../src/trees.ts';
import { touch } from '../src/world.ts';

const PLACES = new URL('../../../apps/web/public/places/', import.meta.url);
const slugs = readdirSync(PLACES).filter((slug) => existsSync(new URL(`${slug}/place.json`, PLACES)));
const read = (slug: string) => JSON.parse(readFileSync(new URL(`${slug}/place.json`, PLACES), 'utf8')) as PlaceManifest;
/** Free of branches this far round a start, and this high, m. */
const ROUND = 5, HIGH = 30;

test('no branch near a start: a rebuilt place may stand its trees otherwise', () => {
  assert.ok(slugs.includes('marshfield'));
  for (const slug of slugs) {
    const place = read(slug);
    if (!place.features?.trees) continue;
    const trees = decodeTrees(readFileSync(new URL(`${slug}/${place.features.trees.file}`, PLACES)));
    for (const [kind, { start: [x, , z] }] of Object.entries(place.spots)) {
      const hit = treeGrid(trees.filter((t) => Math.hypot(t.x - x, t.z - z) < 50), () => 0), at = touch();
      for (let r = 0; r <= ROUND; r++) for (let a = 0; a < 24; a++) for (let y = 0.2; y < HIGH; y += 0.4) {
        const angle = (a / 24) * 2 * Math.PI;
        assert.ok(!hit([x + r * Math.sin(angle), y, z + r * Math.cos(angle)], at), `${slug}, ${kind}: a branch ${r} m away, ${y.toFixed(1)} m up`);
      }
    }
  }
});

test('the RC pilot stands 2 to 4 m from the aircraft, behind its left wing, on every map', () => {
  for (const map of [...MAPS, ...slugs.map((slug) => fieldMapFromManifest(read(slug), `places/${slug}/`))]) {
    const starts = [{ position: map.start, heading: map.startHeading, pilot: map.pilot }, ...Object.values(map.spots ?? {})];
    for (const { position, heading, pilot } of starts) {
      if (!pilot) continue; // a full-size aircraft
      const dx = pilot[0] - position[0], dz = pilot[2] - position[2], sin = Math.sin(heading), cos = Math.cos(heading);
      assert.ok(Math.hypot(dx, dz) >= 2 && Math.hypot(dx, dz) <= 4, `${map.id}: ${Math.hypot(dx, dz)} m`);
      assert.ok(dx * sin + dz * cos < 0 && dx * cos - dz * sin < 0, `${map.id}: behind and to the left`);
    }
  }
});

test('a flight starts in the last view chosen on that aircraft, else a race in chase and others in its own', () => {
  const cadet = findAircraft('cadet')!, tourer = findAircraft('tourer')!;
  assert.equal(openingViewOf(cadet, 'race'), 'chase');
  assert.equal(openingViewOf(cadet, 'race', 'ground'), 'ground');
  assert.equal(openingViewOf(tourer, 'race', 'ground'), 'chase', 'full size: never from the ground');
  for (const mode of ['freeflight', 'mission'] as const) {
    assert.equal(openingViewOf(cadet, mode), 'ground');
    assert.equal(openingViewOf(cadet, mode, 'chase'), 'chase');
    assert.equal(openingViewOf(tourer, mode, 'ground'), 'cockpit', 'full size: never from the ground');
  }
  assert.deepEqual(normalizeViews({ cadet: 'cockpit', tourer: 'moon', x: 3 }), { cadet: 'cockpit' });
  assert.deepEqual(normalizeViews(['chase']), {});
});
