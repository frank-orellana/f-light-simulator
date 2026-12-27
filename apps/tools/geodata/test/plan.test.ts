import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { saveFlyingArea } from '../src/place/flyingArea.ts';
import { checkFlyingArea, closeGround, defaultFlyingArea, defaultSpawn, flattenFor, longestOf, resolveSpots, roundAll, runwayAxes, spawnOn } from '../src/place/plan.ts';

// Lake Tahoe (KTVL): its reference point and its only runway, from FAA NASR.
const origin = { lat: 38.89388888, lon: -119.99533333, elevation: 0 };
const runways = [{
  id: '18/36',
  ends: [{ id: '18', lat: 38.9053225, lon: -119.99198638 }, { id: '36', lat: 38.88247166, lon: -119.99869086 }],
}];
const axes = runwayAxes(origin, runways);
const spawn = spawnOn(axes[0], defaultSpawn(axes[0]));
const spots = resolveSpots(undefined, axes, true);

test('an airport without a recipe is planned as it was built', () => {
  assert.deepEqual(spawn, { start: [263.483, 0, 1152.038], startHeading_deg: -167.086, pilot: [296.077, 1.7, 1159.954] });
  assert.deepEqual(flattenFor('KTVL', axes), [{ name: 'KTVL', x: -0.459, z: 0.91, radius: 1401.29, flatten: 0, blend: 300 }]);
  assert.equal(longestOf(axes), axes[0]);
  assert.deepEqual(runwayAxes(origin, [{ id: '01/19', ends: [{ id: '01', lat: 1, lon: 1 }] }]), [], 'one end is not enough');
});

test('spots on Default: RC kinds beside the runway with their pilot, full-size kinds on the threshold', () => {
  assert.deepEqual(spots.rcAirplane, spawn);
  assert.deepEqual(spots.rcHelicopter, spawn);
  assert.deepEqual(spots.drone, spawn);
  assert.equal(spots.airplane.pilot, undefined);
  assert.deepEqual(spots.helicopter, spots.airplane);
  assert.equal(Math.round(axes[0].axes(spots.airplane.start[0], spots.airplane.start[2]).along), Math.round(-axes[0].length / 2 + 30));
  assert.equal(spots.airplane.startHeading_deg, spawn.startHeading_deg);
});

test('spots: placed, Same as, and an RC kind on a full-size spot stands its pilot beside it', () => {
  const s = resolveSpots({
    drone: { start: [100, 200], heading_deg: 90, pilot: [90, 195] },
    rcHelicopter: { same: 'airplane' },
    airplane: { start: [0, 0], heading_deg: 0, pilot: [5, 5] },
  }, axes, true);
  assert.deepEqual(s.drone, { start: [100, 0, 200], startHeading_deg: 90, pilot: [90, 1.7, 195] });
  assert.deepEqual(s.airplane, { start: [0, 0, 0], startHeading_deg: 0 }, 'no pilot for a full-size kind');
  assert.deepEqual(s.helicopter, s.airplane);
  assert.deepEqual(s.rcHelicopter, { start: [0, 0, 0], startHeading_deg: 0, pilot: [-30, 1.7, -15] });
  assert.throws(() => resolveSpots({ rcAirplane: { same: 'drone' } }, axes, true), /circle/);
  assert.throws(() => resolveSpots({ airplane: { runway: '09/27', start: { along: 0, across: 0 } } }, axes, true), /no runway 09\/27/);
  const field = resolveSpots(undefined, [], false);
  assert.deepEqual(field.rcAirplane, { start: [0, 0, 20], startHeading_deg: 0, pilot: [0, 1.7, 0] });
  assert.deepEqual(field.airplane, { start: [0, 0, 20], startHeading_deg: 0 });
});

test('a flying area holds the start and the pilot', () => {
  const area = defaultFlyingArea(spawn.pilot);
  assert.deepEqual(area, { x: 296, z: 1160, half_m: 1500 });
  assert.deepEqual(checkFlyingArea(area, spots), { area });
  assert.match((checkFlyingArea({ x: 0, z: 0, half_m: 1000 }, spots) as { error: string }).error, /rcAirplane start is outside/);
  assert.ok('error' in checkFlyingArea({ ...area, half_m: 2600 }, spots));
  assert.ok('error' in checkFlyingArea({ x: 1, z: 1 }, spots));
  assert.deepEqual(checkFlyingArea(area, { ...spots, airplane: { start: [9000, 0, 0], startHeading_deg: 0 } }), { area }, 'full-size kinds may start outside');
});

test('saving a flying area changes only that and the version; null goes back to the default', () => {
  const dir = mkdtempSync(join(tmpdir(), 'places-'));
  try {
    mkdirSync(join(dir, 'ktvl'));
    const path = join(dir, 'ktvl', 'place.json');
    const place = {
      id: 'airport:KTVL', slug: 'ktvl', name: 'Lake Tahoe', kind: 'airport', version: 1, origin: { lat: 1, lon: 2 },
      spots, flatten: [], release: { shippable: true }, files: [],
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

test('a place without an airport has fine ground under its packaged photos from close by, and nowhere else', () => {
  // 2400 m along and 400 m wide, but twice that in its last third.
  const mall: [number, number][] = [[-400, -200], [2000, -200], [2000, 600], [1200, 600], [1200, 200], [-400, 200]];
  const wide = { shape: 'circle' as const, zoom: 16, bundled: true, points: [[0, 0], [3000, 0]] as [number, number][] };
  const grounds = closeGround('Mall', [{ shape: 'polygon', zoom: 18, bundled: true, points: mall }, wide]);
  assert.deepEqual(grounds, [
    { name: 'Mall', x: 0, z: 0, radius: 447.214 }, { name: 'Mall', x: 800, z: 200, radius: 565.685 }, { name: 'Mall', x: 1600, z: 200, radius: 565.685 },
  ]);
  const { x, z, radius } = roundAll(grounds)!;
  for (const g of grounds) assert.ok(Math.hypot(g.x - x, g.z - z) + g.radius <= radius + 0.01);
  assert.deepEqual(roundAll(grounds.slice(0, 1)), { x: 0, z: 0, radius: 447.214 });
  assert.deepEqual(closeGround('Square', [{ ...wide, zoom: 18, points: [[50, 0], [150, 0]] }]), [{ name: 'Square', x: 50, z: 0, radius: 100 }]);
  assert.deepEqual(closeGround('Streamed', [wide, { shape: 'polygon', zoom: 18, bundled: false, points: mall }]), []);
});
