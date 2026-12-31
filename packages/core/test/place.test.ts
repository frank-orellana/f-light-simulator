import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { insideField } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import { MARSHFIELD, RUNWAY_HEADING, RUNWAY_LENGTH } from '../src/marshfield.ts';
import {
  fieldMapFromAirport, fieldMapFromManifest, filterPlaces, mergePlaceCatalog, withPreviews, parseEdgeLights,
  parseRunwayMarking, parseVgsi, placeDataFiles, placeDetailAreas, selectCacheEvictions, TIER_MAX_ZOOM,
  type PlaceIndexEntry, type PlaceManifest,
} from '../src/place.ts';

// Marshfield as geodata builds it (pnpm places build KGHG): the same place as marshfield.ts.
const place = JSON.parse(readFileSync(new URL('./cases/marshfield.place.json', import.meta.url), 'utf8')) as PlaceManifest;

const near = (a: number, b: number, within: number, what: string) =>
  assert.ok(Math.abs(a - b) <= within, `${what}: ${a} vs ${b}`);

test('only manifest-listed package tiles resolve under the place URL', () => {
  const paths = ['tiles/imagery/18/7/6.jpg', 'tiles/terrain/15/3/1.bin'];
  const files = [...paths, 'tiles/imagery/../other.jpg', 'trees.bin'].map(path => ({ path, bytes: 1, sha256: '' }));
  const map = fieldMapFromManifest({ ...place, files, imagery: undefined }, 'places/trial/');
  assert.deepEqual([...map.bundledTiles!], paths.map(p => [p, 'places/trial/' + p]));
});

test('a place with distant mountains credits their photo too', () => {
  const sources = [...place.sources, { id: 'far-photo', credit: 'Far photo' }] as PlaceManifest['sources'];
  const mountains = { file: 'mountains.bin', format: 'FLMT', sourceId: 'x', photo: 'mountains.jpg', photoSourceId: 'far-photo' } as const;
  const map = fieldMapFromManifest({ ...place, sources, mountains }, 'places/trial/');
  assert.deepEqual(map.mountains, { file: 'places/trial/mountains.bin', photo: 'places/trial/mountains.jpg' });
  assert.match(map.imageryCredit!, /Far photo/);
  assert.doesNotMatch(fieldMapFromManifest({ ...place, sources }, 'places/trial/').imageryCredit!, /Far photo/);
});

test('a place with a city in sight has its skyline', () => {
  const skyline = { file: 'skyline.bin', format: 'FLWP', sourceId: 'x' } as const;
  assert.equal(fieldMapFromManifest({ ...place, skyline }, 'places/trial/').skyline, 'places/trial/skyline.bin');
  assert.equal(fieldMapFromManifest(place, 'places/trial/').skyline, undefined);
});

test('a built place becomes the field map it was built from', () => {
  const map = fieldMapFromManifest(place, 'places/marshfield/');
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
  assert.deepEqual(Object.keys(map.spots!), ['rcAirplane', 'rcHelicopter', 'drone', 'airplane', 'helicopter']);
  assert.equal(map.spots!.airplane!.pilot, undefined, 'a full-size airplane has no RC pilot');
  assert.ok(map.spots!.rcHelicopter!.pilot);
  const [poi] = map.pois!, [want] = MARSHFIELD.pois!;
  near(poi.x, want.x, 0.01, 'poi x');
  near(poi.z, want.z, 0.01, 'poi z');
  near(poi.radius, want.radius, 0.01, 'poi radius');
  assert.equal(poi.flatten, 0);
});

test('the ground view flies around the pilot, however far the runway end is from the origin', () => {
  // Lake Tahoe (KTVL) starts 1152 m north of its reference point.
  const rcAirplane = { start: [263, 0, 1152] as Vec3, startHeading_deg: -167, pilot: [296, 1.7, 1160] as Vec3 };
  const spots = { ...place.spots, rcAirplane };
  const map = fieldMapFromManifest({ ...place, spots }, '');
  assert.ok(insideField(map, 263, 1152, true));
  assert.ok(insideField(map, 296, 2100, true));
  assert.ok(!insideField(map, 296, -400, true));
  // San Francisco's airport: its city, 20 km north of it, is part of the map; the towns as far the other way are not.
  const sfo = fieldMapFromManifest({ ...place, origin: { ...place.origin, lat: 37.61881, lon: -122.37542, elevation_m: 4 } }, '');
  assert.ok(insideField(sfo, -9200, 23_500) && !insideField(sfo, 0, -11_000) && insideField(sfo, 9000, 0));
  assert.ok(insideField(map, 0, -9000), 'following views stay centred on the origin');
  const own = fieldMapFromManifest({ ...place, spots, flyingArea: { x: 0, z: 500, half_m: 1500 } }, '');
  assert.ok(insideField(own, 1400, -900, true));
  assert.ok(!insideField(own, 1600, 0, true));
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
  assert.deepEqual(placeDataFiles(place), { buildings: 'buildings.json', water: 'water.json', streets: 'streets.bin' });
  const water = { cell: 5, reach: 10, rows: [[0, 1]] };
  const streets = [{ kind: 'minor' as const, width_m: 7.5, points: [[0, 0], [10, 0]] as [number, number][] }];
  const map = fieldMapFromManifest(place, '', { buildings: [[1, 2, 8, 10, 0, 3, 5, 'house']], water, streets });
  assert.equal(map.streets, streets);
  assert.equal(map.structures.length, 2);
  assert.equal(map.structures[1].kind, 'house');
  assert.equal(map.water, water);
  assert.equal(map.terrainFile, 'terrain.bin');
});

test('another schema is refused', () => {
  assert.throws(() => fieldMapFromManifest({ ...place, schema: 1 }, ''));
  assert.throws(() => fieldMapFromManifest({ ...place, schema: 2 }, ''), /schema 2, expected 6/);
});

const zone = { name: 'hub', x: 0, z: 0, radius_m: 2500, maxZoom: 15 };
const polygon = { name: 'harbour', points: [[0, 0], [2000, 0], [2000, 900], [0, 900]] as [number, number][], maxZoom: 15 };

test('detail polygons and painted tiles reach the field map', () => {
  const map = fieldMapFromManifest({ ...place, detailZones: [zone], detailPolygons: [polygon], detailTiles: [{ z: 15, x: 9876, y: 12121 }] }, '');
  assert.deepEqual(map.detailZones, [{ name: 'hub', x: 0, z: 0, radius: 2500, maxZoom: 15 }]);
  assert.deepEqual(map.detailPolygons, [{ name: 'harbour', points: polygon.points, maxZoom: 15 }]);
  assert.deepEqual(map.detailTiles, [{ z: 15, x: 9876, y: 12121, maxZoom: 15 }]);
  // None given, none there.
  const plain = fieldMapFromManifest({ ...place, detailZones: undefined }, '');
  assert.equal(plain.detailZones ?? plain.detailPolygons ?? plain.detailTiles, undefined);
});

test('a bad polygon, a tile off the grid or an unknown tier is refused', () => {
  const two = { ...polygon, points: [[0, 0], [1, 1]] as [number, number][] };
  assert.throws(() => fieldMapFromManifest({ ...place, detailPolygons: [two] }, ''), /three or more/);
  assert.throws(() => placeDetailAreas({ id: 'x', detailTiles: [{ z: 2, x: 4, y: 0 }] }), /2\/4\/0/);
  assert.throws(() => placeDetailAreas({ id: 'x', detailTiles: [{ z: 15, x: 1.5, y: 0 }] }), /not a tile/);
  assert.throws(() => placeDetailAreas({ id: 'x', tier: 'ultra' as never }), /unknown tier/);
});

test('a place\'s tier caps the zoom its detail areas stream to; no tier is high', () => {
  const areas = { id: 'x', detailZones: [{ ...zone, maxZoom: 15 }], detailPolygons: [polygon], detailTiles: [{ z: 16, x: 1, y: 1 }] };
  const zooms = (tier?: PlaceManifest['tier']) => {
    const a = placeDetailAreas({ ...areas, tier });
    return [a.detailZones![0].maxZoom, a.detailPolygons![0].maxZoom, a.detailTiles![0].maxZoom];
  };
  assert.deepEqual(zooms(), [15, 15, 16]);
  assert.deepEqual(zooms('high'), [15, 15, 16]);
  assert.deepEqual(zooms('hero'), [15, 15, 16]);
  assert.deepEqual(zooms('medium'), [14, 14, 14]);
  assert.deepEqual(zooms('low'), [13, 13, 13]); // the world tiles' own finest: no deeper detail at all
  assert.deepEqual(TIER_MAX_ZOOM, { hero: 19, high: 18, medium: 14, low: 13 });
  assert.equal(placeDetailAreas({ ...areas, tier: 'medium' }).tier, 'medium');
  assert.equal(fieldMapFromManifest({ ...place, tier: 'low', detailZones: [zone] }, '').detailZones![0].maxZoom, 13);
});

test('every place the game ships is schema 6 and reads', () => {
  for (const slug of ['kbos', 'kowd', 'ktvl', 'marshfield', 'mslp']) {
    const url = new URL(`../../../apps/web/public/places/${slug}/place.json`, import.meta.url);
    const shipped = JSON.parse(readFileSync(url, 'utf8')) as PlaceManifest;
    assert.equal(shipped.schema, 6, slug);
    assert.doesNotThrow(() => placeDetailAreas(shipped), slug);
  }
});

const entry = (slug: string, version: number, shippable = true, path = `${slug}/place.json`): PlaceIndexEntry => ({
  id: `airport:${slug.toUpperCase()}`, slug, name: slug, kind: 'airport',
  lat: 42, lon: -70, version, path, bytes: 1_000_000, shippable, bundleIn: [],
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

test('withPreviews gives a place the picture of the first list that has one', () => {
  const pictured = (slug: string, version: number, previewUrl?: string) => ({ ...entry(slug, version), ...(previewUrl && { preview: previewUrl, previewUrl }) });
  const packed = [pictured('boston', 1, 'app/boston'), pictured('plymouth', 1)], listed = [pictured('boston', 2, 'far/boston'), pictured('plymouth', 1, 'far/plymouth'), pictured('duxbury', 1)];
  const shown = withPreviews([listed[0], packed[1], listed[2]], packed, listed);
  assert.deepEqual(shown.map((p) => [p.slug, p.version, p.previewUrl]), [['boston', 2, 'app/boston'], ['plymouth', 1, 'far/plymouth'], ['duxbury', 1, undefined]]);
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

test('FAA runway marking, VGSI, edge lighting, windsock, and radio metadata parse cleanly', () => {
  assert.equal(parseRunwayMarking('PIR'), 'precision');
  assert.equal(parseRunwayMarking('NPI'), 'nonprecision');
  assert.equal(parseRunwayMarking('BSC'), 'basic');
  assert.equal(parseRunwayMarking('NONE'), undefined);

  assert.deepEqual(parseVgsi('P4L', 3.0), { kind: 'papi', boxes: 4, side: 'left', angle_deg: 3.0 });
  assert.deepEqual(parseVgsi('P2R', 3.5), { kind: 'papi', boxes: 2, side: 'right', angle_deg: 3.5 });
  assert.deepEqual(parseVgsi('V4L', null), { kind: 'vasi', boxes: 4, side: 'left', angle_deg: 3.0 });
  assert.equal(parseVgsi('NONE', 3.0), undefined);

  assert.equal(parseEdgeLights('HIGH'), 'high');
  assert.equal(parseEdgeLights('MED'), 'medium');
  assert.equal(parseEdgeLights('LOW'), 'low');

  const map = fieldMapFromAirport({
    code: 'KBOS',
    slug: 'kbos',
    name: 'Boston Logan',
    lat: 42.3656,
    lon: -71.0096,
    elevation_m: 6,
    magVar_deg: -14,
    towerType: 'ATCT',
    ctaf: '122.95',
    windsock: true,
    segmentedCircle: true,
    frequencies: [{ type: 'TWR', mhz: 128.8 }],
    navaids: [{ ident: 'BOS', name: 'Boston VOR-DME', type: 'VOR-DME', mhz: 112.7, lat: 42.357, lon: -70.989 }],
    runways: [{
      id: '04R/22L',
      length_m: 3050,
      width_m: 46,
      surface: 'ASPH',
      edgeLights: 'HIGH',
      ends: [
        { id: '04R', lat: 42.350, lon: -71.015, displacedThreshold_m: 0, marking: 'PIR', vgsi: 'P4L', glideAngle_deg: 3.0, approachLights: 'ALSF2', ils: 'ILS' },
        { id: '22L', lat: 42.375, lon: -70.995, displacedThreshold_m: 0, marking: 'PIR', vgsi: 'P4R', glideAngle_deg: 3.0 },
      ],
    }],
  });
  const rwy = map.structures[0].runway!;
  assert.equal(rwy.edgeLights, 'high');
  assert.equal(rwy.ends[0].marking, 'precision');
  assert.deepEqual(rwy.ends[0].vgsi, { kind: 'papi', boxes: 4, side: 'left', angle_deg: 3.0 });
  assert.equal(rwy.ends[0].ils, 'ILS');
  assert.equal(map.airportMeta?.magVar_deg, -14);
  assert.equal(map.airportMeta?.windsock?.segmentedCircle, true);
  assert.equal(map.airportMeta?.frequencies?.length, 2);
  assert.equal(map.airportMeta?.navaids?.length, 1);
  assert.ok(Math.hypot(map.airportMeta!.navaids![0].x, map.airportMeta!.navaids![0].z) > 100);
});
