import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MARSHFIELD, RUNWAY_HEADING, RUNWAY_LENGTH } from '../src/marshfield.ts';
import {
  fieldMapFromAirport, fieldMapFromManifest, filterPlaces, mergePlaceCatalog, placeDataFiles,
  selectCacheEvictions, type PlaceIndexEntry, type PlaceManifest,
} from '../src/place.ts';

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

const entry = (slug: string, version: number, shippable = true, path = `${slug}/place.json`): PlaceIndexEntry => ({
  id: `airport:${slug.toUpperCase()}`, slug, name: slug, kind: 'airport',
  lat: 42, lon: -70, version, path, bytes: 1_000_000, shippable,
});

test('mergePlaceCatalog lets newer remote versions override bundled places and gates unshippable remote entries', () => {
  const bundled = [entry('marshfield', 1, true, '../maps/marshfield/place.json'), entry('plymouth', 2)];
  const remote = [
    entry('marshfield', 2, true, 'marshfield/place.json'), // newer -> overrides bundled
    entry('plymouth', 2, true, 'plymouth/v2.json'),        // same version -> keep bundled
    entry('boston', 1, true),                              // new shippable online airport
    entry('draft-field', 1, false),                        // unshippable -> blocked in prod
  ];
  const prod = mergePlaceCatalog(bundled, remote);
  assert.deepEqual(prod.map((p) => [p.slug, p.version, p.path]), [
    ['boston', 1, 'boston/place.json'],
    ['marshfield', 2, 'marshfield/place.json'],
    ['plymouth', 2, 'plymouth/place.json'],
  ]);

  const dev = mergePlaceCatalog(bundled, remote, { allowUnshippable: true });
  assert.equal(dev.some((p) => p.slug === 'draft-field'), true);
});

test('selectCacheEvictions evicts oldest unpinned places until within budget', () => {
  const evict = selectCacheEvictions([
    { slug: 'pinned-old', bytes: 150, lastUsed: 1, pinned: true },
    { slug: 'oldest', bytes: 100, lastUsed: 2 },
    { slug: 'middle', bytes: 100, lastUsed: 3 },
    { slug: 'newest', bytes: 100, lastUsed: 4 },
  ], 300);
  assert.deepEqual(evict, ['oldest', 'middle']);
});

test('filterPlaces ranks exact ICAO/FAA code matches above name and description matches', () => {
  const items = [
    { id: 'marshfield', name: 'Marshfield, MA', code: 'KGHG', description: 'Municipal airport' },
    { id: 'kowd', name: 'Norwood Memorial Airport', code: 'KOWD', description: 'Near Boston' },
    { id: 'town', name: 'Town airfield', description: 'Two strips for practice' },
  ];
  assert.deepEqual(filterPlaces(items, '').map((x) => x.id), ['marshfield', 'kowd', 'town']);
  assert.deepEqual(filterPlaces(items, 'owd').map((x) => x.id), ['kowd']);
  assert.deepEqual(filterPlaces(items, 'KGHG').map((x) => x.id), ['marshfield']);
  assert.deepEqual(filterPlaces(items, 'norwood').map((x) => x.id), ['kowd']);
  assert.deepEqual(filterPlaces(items, 'practice').map((x) => x.id), ['town']);
  assert.deepEqual(filterPlaces(items, 'zzzz'), []);
});

test('fieldMapFromAirport builds a flyable fallback map with procedural runways and spawn', () => {
  const map = fieldMapFromAirport({
    code: 'MSLP',
    slug: 'mslp',
    name: 'El Salvador International Airport',
    country: 'SV',
    lat: 13.4409,
    lon: -89.0557,
    elevation_m: 31,
    runways: [{
      id: '07/25',
      length_m: 3200,
      width_m: 45,
      surface: 'ASP',
      ends: [
        { id: '07', lat: 13.436, lon: -89.070, displacedThreshold_m: 0 },
        { id: '25', lat: 13.446, lon: -89.041, displacedThreshold_m: 0 },
      ],
    }],
  });
  assert.equal(map.id, 'mslp');
  assert.equal(map.structures.length, 1);
  assert.equal(map.structures[0].kind, 'runway');
  assert.equal(map.structures[0].surface, 'asphalt');
  assert.equal(map.structures[0].runway?.id, '07/25');
  assert.ok(map.structures[0].length > 3000);
  assert.ok(map.world);
  assert.equal(map.pois?.length, 1);
  assert.equal(map.pois?.[0].flatten, 0);
  assert.ok((map.pois?.[0].radius ?? 0) > 1500);

  // Fallback strip when an airport has no located runway endpoints
  const fallback = fieldMapFromAirport({
    code: 'TEST', slug: 'test', name: 'Test Strip', lat: 0, lon: 0, elevation_m: 0, runways: [],
  });
  assert.equal(fallback.structures.length, 1);
  assert.equal(fallback.structures[0].runway?.id, '36/18');
});
