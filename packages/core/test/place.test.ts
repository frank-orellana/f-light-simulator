import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MARSHFIELD, RUNWAY_HEADING, RUNWAY_LENGTH } from '../src/marshfield.ts';
import { fieldMapFromManifest, placeDataFiles, type PlaceManifest } from '../src/place.ts';

// Marshfield as geodata builds it (pnpm build-place KGHG): the same place as marshfield.ts.
const place = JSON.parse(readFileSync(new URL('./cases/marshfield.place.json', import.meta.url), 'utf8')) as PlaceManifest;

const near = (a: number, b: number, within: number, what: string) =>
  assert.ok(Math.abs(a - b) <= within, `${what}: ${a} vs ${b}`);

test('a built place becomes the field map it was built from', () => {
  const map = fieldMapFromManifest(place, 'maps/marshfield/');
  assert.equal(map.id, 'marshfield');
  assert.deepEqual(map.origin, MARSHFIELD.origin);
  assert.equal(map.worldReach, MARSHFIELD.worldReach);
  assert.equal(map.terrainFile, MARSHFIELD.terrainFile);
  assert.equal(map.treeFile, MARSHFIELD.treeFile);
  assert.deepEqual(map.imagery, MARSHFIELD.imagery);
  for (let i = 0; i < 3; i++) {
    near(map.start[i], MARSHFIELD.start[i], 0.01, `start ${i}`);
    near(map.pilot[i], MARSHFIELD.pilot[i], 0.01, `pilot ${i}`);
  }
  near(map.startHeading, MARSHFIELD.startHeading, 1e-4, 'start heading');
  const [poi] = map.pois!, [want] = MARSHFIELD.pois!;
  near(poi.x, want.x, 0.01, 'poi x');
  near(poi.z, want.z, 0.01, 'poi z');
  near(poi.radius, want.radius, 0.01, 'poi radius');
  assert.equal(poi.flatten, 0);
});

test('its runway runs end to end, as wide as the FAA says', () => {
  const [runway, ...rest] = fieldMapFromManifest(place, 'maps/marshfield').structures;
  assert.equal(rest.length, 0, 'no buildings without their file');
  assert.equal(runway.kind, 'runway');
  assert.equal(runway.surface, 'asphalt');
  near(runway.length, RUNWAY_LENGTH, 0.01, 'length');
  near(runway.heading!, RUNWAY_HEADING, 1e-5, 'heading'); // the index's ends are 1e-8° from marshfield.ts's
  near(runway.width, 30.48, 1e-9, 'width');
  assert.deepEqual(runway.runway, {
    id: '06/24',
    ends: [
      { id: '06', displacedThreshold_m: 91.44 },
      { id: '24', displacedThreshold_m: 91.44 },
    ],
  });
});

test('buildings and water come from the files the manifest names', () => {
  assert.deepEqual(placeDataFiles(place), { buildings: 'buildings.json', water: 'water.json' });
  const water = { cell: 5, reach: 10, rows: [[0, 1]] };
  const map = fieldMapFromManifest(place, '', { buildings: [[1, 2, 8, 10, 0, 3, 5, 'house']], water });
  assert.equal(map.structures.length, 2);
  assert.equal(map.structures[1].kind, 'house');
  assert.equal(map.water, water);
  assert.equal(map.terrainFile, 'terrain.bin');
});

test('another schema is refused', () => {
  assert.throws(() => fieldMapFromManifest({ ...place, schema: 2 }, ''));
});
