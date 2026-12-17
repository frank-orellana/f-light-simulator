import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { saveFlyingArea } from '../src/place/flyingArea.ts';
import { checkFlyingArea, defaultFlyingArea, defaultSpawn, flattenFor, longestOf, runwayAxes, spawnOn } from '../src/place/plan.ts';

// Lake Tahoe (KTVL): its reference point and its only runway, from FAA NASR.
const origin = { lat: 38.89388888, lon: -119.99533333, elevation: 0 };
const runways = [{
  id: '18/36',
  ends: [{ id: '18', lat: 38.9053225, lon: -119.99198638 }, { id: '36', lat: 38.88247166, lon: -119.99869086 }],
}];
const axes = runwayAxes(origin, runways);
const spawn = spawnOn(axes[0], defaultSpawn(axes[0]));

test('an airport without a recipe is planned as it was built', () => {
  assert.deepEqual(spawn, { start: [263.483, 0, 1152.038], startHeading_deg: -167.086, pilot: [296.077, 1.7, 1159.954] });
  assert.deepEqual(flattenFor('KTVL', axes), [{ name: 'KTVL', x: -0.459, z: 0.91, radius: 1401.29, flatten: 0, blend: 300 }]);
  assert.equal(longestOf(axes), axes[0]);
  assert.deepEqual(runwayAxes(origin, [{ id: '01/19', ends: [{ id: '01', lat: 1, lon: 1 }] }]), [], 'one end is not enough');
});

test('a flying area holds the start and the pilot', () => {
  const area = defaultFlyingArea(spawn.pilot);
  assert.deepEqual(area, { x: 296, z: 1160, half_m: 1500 });
  assert.deepEqual(checkFlyingArea(area, spawn), { area });
  assert.match((checkFlyingArea({ x: 0, z: 0, half_m: 1000 }, spawn) as { error: string }).error, /start is outside/);
  assert.ok('error' in checkFlyingArea({ ...area, half_m: 2600 }, spawn));
  assert.ok('error' in checkFlyingArea({ x: 1, z: 1 }, spawn));
});

test('saving a flying area changes only that and the version; null goes back to the default', () => {
  const dir = mkdtempSync(join(tmpdir(), 'places-'));
  try {
    mkdirSync(join(dir, 'ktvl'));
    const path = join(dir, 'ktvl', 'place.json');
    const place = {
      id: 'airport:KTVL', slug: 'ktvl', name: 'Lake Tahoe', kind: 'airport', version: 1, origin: { lat: 1, lon: 2 },
      spawn, flatten: [], release: { shippable: true }, files: [],
    };
    writeFileSync(path, JSON.stringify(place));
    const area = { x: 300, z: 1000, half_m: 1500 };
    saveFlyingArea(dir, 'ktvl', area);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { ...place, version: 2, flyingArea: area });
    assert.equal(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')).places[0].version, 2);
    assert.equal(saveFlyingArea(dir, 'ktvl', area).version, 2, 'the same area again changes nothing');
    assert.throws(() => saveFlyingArea(dir, 'ktvl', { x: 0, z: 0, half_m: 500 }), /outside/);
    assert.throws(() => saveFlyingArea(dir, '../ktvl', area), /No such/);
    saveFlyingArea(dir, 'ktvl', null);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { ...place, version: 3 });
  } finally {
    rmSync(dir, { recursive: true });
  }
});
