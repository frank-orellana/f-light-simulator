import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CitySolids } from '@f-light/core/citySolids';
import { emptyCover } from '@f-light/core/cityModels';
import { MeshoptSimplifier } from 'meshoptimizer';
import { withAlcatraz } from '../src/place/alcatraz.ts';
import type { CityPart } from '../src/place/cityTiles.ts';
import { geoToLocal, tileOf } from '../src/place/simCore.ts';
import { facesOf } from '../src/place/solid.ts';

const ISLAND = { lat: 37.8267, lon: -122.423, elevation: 0 };
const block = (lat: number, lon: number, lot: number): CityPart => ({ solid: { points: [], triangles: [] }, centre: { lat, lon, elevation: 0 }, lot, look: () => ({ facade: 'plain', wall: [0, 0, 0], roof: [0, 0, 0] }) });
/** The scan's cellhouse and the barracks by the dock. */
const scan = [block(37.82669, -122.42285, 9001), block(37.82671, -122.42170, 9002)];

test('Alcatraz: its landmarks once each, as high as scanned, and the scan\'s cellhouse gone', async () => {
  await MeshoptSimplifier.ready;
  const tile = tileOf(ISLAND.lat, ISLAND.lon, 14), parts: CityPart[] = [];
  const read = withAlcatraz(async function* ({ x, y }) { if (x === tile.x && y === tile.y) yield* scan; });
  for (const x of [tile.x - 1, tile.x, tile.x + 1]) for (const y of [tile.y - 1, tile.y, tile.y + 1]) for await (const p of read({ z: 14, x, y })) parts.push(p);
  assert.deepEqual(parts.filter((p) => p.lot > 9000).map((p) => p.lot), [9002]);

  const city = new CitySolids();
  const buildings = parts.filter((p) => p.lot < 9000).map((p) => {
    const { points, ...rest } = facesOf(p.solid, p), [east, north] = geoToLocal(ISLAND, p.centre.lat, p.centre.lon), at = points.map(([x, y, z]) => [x + east, y, z + north]);
    return { u: 0.5, v: 0.5, tall: Math.max(...at.map((q) => q[1])), facade: 'plain' as const, wall: [0, 0, 0] as const, roof: [0, 0, 0] as const, points: at.flat(), ...rest };
  });
  const faces = buildings.reduce((n, b) => n + b.own, 0);
  assert.ok(faces > 2000 && faces < 7000, `${faces} faces`);
  city.add('t', { cover: emptyCover(), buildings }, { x0: -600, x1: 600, z0: -600, z1: 600 });
  const near = (east: number, north: number, high: number) => { const top = city.topAt(east, north, () => 0, 0); assert.ok(Math.abs(top - high) < 1, `${top}, not ${high}`); };
  near(20, -5 + 3, 10); // the cells' roof
  near(76.2, -52, 27.7); // the lighthouse
  near(-72, 93.5, 31.6); // the water tower
  near(108.5, 40, 21.7); // the guard tower by the dock
  near(-120.2, 172.2, 39); // the powerhouse's chimney
});
