import assert from 'node:assert/strict';
import test from 'node:test';
import { cityOf, cityZones, COVER, covered, decodeCityTile, emptyCover, encodeCityTile, fitBridges, isCityTile, setCover, type CityBuilding } from '../src/cityModels.ts';
import { tileBounds, tileOf, tileRect } from '../src/worldTiles.ts';

const building: CityBuilding = {
  u: 0.25, v: 0.75, tall: 41.3, facade: 'glass', wall: [140, 150, 160], roof: [90, 91, 92],
  points: [-10, -1.2, -10, 10, -1.2, -10, 10, 41.3, -10, -10, 41.3, 200.02],
  faces: [{ corners: [0, 1, 2, 0, 2, 3], start: 3, length: 20.01 }, { corners: [1, 2, 3], start: 0, length: 0 }, { corners: [0, 2, 3], start: 0, length: 0 }],
  large: 1, own: 2,
};

test('FLCM city tiles: buildings and the ground they cover come back as they were', () => {
  const cover = emptyCover();
  setCover(cover, 0.5, 0.25);
  const bytes = encodeCityTile({ cover, buildings: [building, { ...building, facade: 'brick' }] });
  assert.ok(isCityTile(bytes));
  const tile = decodeCityTile(bytes);
  assert.equal(tile.buildings.length, 2);
  assert.equal(tile.buildings[1].facade, 'brick');
  const [b] = tile.buildings;
  assert.ok(Math.abs(b.u - 0.25) < 1e-4 && Math.abs(b.v - 0.75) < 1e-4 && Math.abs(b.tall - 41.3) < 0.051);
  assert.deepEqual([b.facade, b.wall, b.roof, b.large, b.own], ['glass', [140, 150, 160], [90, 91, 92], 1, 2]);
  Array.from(b.points).forEach((p, i) => assert.ok(Math.abs(p - building.points[i]) <= 0.0101));
  assert.deepEqual(b.faces.map((f) => Array.from(f.corners)), building.faces.map((f) => f.corners));
  assert.ok(Math.abs(b.faces[0].start - 3) < 0.016 && Math.abs(b.faces[0].length - 20.01) < 0.016);
  assert.ok(covered(tile.cover, 0.5, 0.25));
  assert.ok(!covered(tile.cover, 0.5 + 2 / COVER, 0.25) && !covered(tile.cover, 1.2, 0.25) && !covered(tile.cover, 0.5, -0.1));
});

test('FLCM: another version, or not one at all, is told apart', () => {
  const bytes = encodeCityTile({ cover: emptyCover(), buildings: [] });
  bytes[4] = 99;
  assert.ok(!isCityTile(bytes) && !isCityTile(new Uint8Array(4)));
  assert.throws(() => decodeCityTile(bytes), /version/);
});

test('city tiles are asked for only where there is a city model', () => {
  assert.equal(cityOf(tileOf(42.3575, -71.056, 14)), 'boston');
  assert.equal(cityOf(tileOf(42.19, -71.17, 14)), undefined); // Norwood
  assert.equal(cityOf(tileOf(40.7, -74, 14)), undefined);
});

test('the sharp ground of a city lies where the city is, on maps near enough', () => {
  const logan = { lat: 42.36294444, lon: -71.00638888, elevation: 6 };
  const [zone, ...more] = cityZones(logan, 20_000);
  assert.equal(more.length, 0);
  assert.ok(Math.abs(zone.x + 4570) < 40 && Math.abs(zone.z + 772) < 20, `${zone.x}, ${zone.z}`);
  assert.deepEqual(cityZones(logan, 4000), []);
  // Beyond the map's own ground: as fine as the world's tiles have ground for.
  assert.deepEqual([zone.maxZoom, cityZones(logan, 20_000, 4000)[0].maxZoom], [16, 15]);
});

test('a spot outside a city\'s middle has its own photo, past the map\'s own ground too', () => {
  const ksfo = { lat: 37.6188, lon: -122.3754, elevation: 4 }, [middle, ...spots] = cityZones(ksfo, 30_000, 7168);
  assert.equal(middle.maxZoom, 15);
  assert.deepEqual(spots.map((s) => s.maxZoom), [15, 17, 15, 17, 17]);
  assert.ok(spots.every((s) => s.z > 20_000 && s.radius <= 2500));
});

test('two lengths of a bridge that meet still do on a map whose origin is far away', () => {
  const tile = tileOf(37.815, -122.3585, 14), b = tileBounds(tile), airport = { lat: 37.6189, lon: -122.375, elevation: 0 };
  const near = tileRect({ lat: (b.south + b.north) / 2, lon: b.west, elevation: 0 }, tile), wide = near.x1 - near.x0;
  const length = (u: number, from: number, to: number): CityBuilding => ({ ...building, sea: true, u, points: [from, 50, 0, to, 50, 0, to, 50, 10], faces: [], large: 0, own: 0 });
  const city = { cover: emptyCover(), buildings: [length(0.25, 0, wide / 8), length(0.5, -wide / 8, 0), { ...building }] };
  fitBridges(city, tile, airport);
  const r = tileRect(airport, tile), at = (n: number, corner: number) => r.x0 + city.buildings[n].u * (r.x1 - r.x0) + city.buildings[n].points[corner * 3];
  assert.ok(Math.abs(at(0, 1) - at(1, 0)) < 0.005, `${at(0, 1) - at(1, 0)} m apart`);
  assert.ok(Math.abs(r.x1 - r.x0 - wide) > 4); // they would be 1.2 m apart
  assert.equal(city.buildings[0].points[1], 50);
  assert.equal(city.buildings[2].points, building.points); // a house is as it was
});
