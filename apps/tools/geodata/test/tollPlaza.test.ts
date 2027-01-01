import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyCover } from '@f-light/core/cityModels';
import { CitySolids } from '@f-light/core/citySolids';
import { MeshoptSimplifier } from 'meshoptimizer';
import type { CityPart } from '../src/place/cityTiles.ts';
import { libraryBridges } from '../src/place/libraryBridges.ts';
import { geoToLocal, localToGeo, tileOf } from '../src/place/simCore.ts';
import { facesOf } from '../src/place/solid.ts';
import { withTollPlaza } from '../src/place/tollPlaza.ts';

/** The road just north of the toll canopy, and the way from there to the bridge. */
const PLAZA = { lat: 37.807298, lon: -122.475838, elevation: 0 }, HEADING = -38.3027 * Math.PI / 180;
const at = (x: number, z: number): [number, number] => [x * Math.cos(HEADING) + z * Math.sin(HEADING), z * Math.cos(HEADING) - x * Math.sin(HEADING)];
const tile = tileOf(PLAZA.lat, PLAZA.lon, 14);
/** The game's collision world of some parts, m east and north of the plaza, their ground at 0. */
function solids(parts: readonly CityPart[]) {
  const city = new CitySolids(), out = { depth: 0, normal: [0, 0, 0] as [number, number, number] };
  const buildings = parts.map((p) => {
    const { points, ...rest } = facesOf(p.solid, { ...p, raised: p.bridge }), [east, north] = geoToLocal(PLAZA, p.centre.lat, p.centre.lon), moved = points.map(([x, y, z]) => [x + east, y, z + north]);
    return { u: 0.5, v: 0.5, tall: Math.max(...moved.map((q) => q[1])), facade: 'plain' as const, wall: [0, 0, 0] as const, roof: [0, 0, 0] as const, points: moved.flat(), ...rest };
  });
  city.add('t', { cover: emptyCover(), buildings }, { x0: -3000, x1: 3000, z0: -3000, z1: 3000 });
  return { faces: buildings.reduce((n, b) => n + b.own, 0), top: (x: number, z: number) => city.topAt(...at(x, z), () => 0, 0), solid: (x: number, y: number, z: number) => { const [east, north] = at(x, z); return city.wayOut([east, y, north], out, () => 0, 0); } };
}

test('the toll plaza: its models as high as scanned, and the scan\'s own blocks there gone', async () => {
  await MeshoptSimplifier.ready;
  const block = (x: number, z: number, lot: number): CityPart => {
    const [lat, lon] = localToGeo(PLAZA, ...at(x, z));
    return { solid: { points: [], triangles: [] }, centre: { lat, lon, elevation: 0 }, lot, look: () => ({ facade: 'plain', wall: [0, 0, 0], roof: [0, 0, 0] }) };
  };
  const read = withTollPlaza(async function* ({ x, y }) { if (x === tile.x && y === tile.y) yield* [block(-22, -10, 9001), block(100, -13, 9002), block(-74, -25, 9003)]; }), found = new Set<CityPart>();
  for (const x of [tile.x - 1, tile.x, tile.x + 1]) for (const y of [tile.y - 1, tile.y, tile.y + 1]) for await (const p of read({ z: 14, x, y })) found.add(p);
  const parts = [...found];
  assert.deepEqual(parts.filter((p) => p.lot > 9000).map((p) => p.lot), [9003]); // the workshops beside it stay

  const { faces, top, solid } = solids(parts.filter((p) => p.lot < 9000));
  assert.ok(faces > 1000 && faces < 7000, `${faces} faces`);
  const near = (x: number, z: number, high: number) => assert.ok(Math.abs(top(x, z) - high) < 0.7, `${x}, ${z}: ${top(x, z)}, not ${high}`);
  near(-3, -23, 5.15); // the canopy
  near(-27, -8, 9.6); // the offices
  near(50, 36, 4.65); // the Round House
  near(95, -9, 4.3); // the visitors' centre, from its own ground
  near(8, 10, 0.15); // the road
  // Through between two booths, under the canopy; and under a lamp by the road and the roof at the bus stop.
  for (let z = -40; z < 0; z += 0.25) for (const up of [0.5, 2, 3.5]) assert.ok(!solid(1.55, up, z), `the lane, ${up} m up at ${z}`);
  assert.ok(solid(-1.2, 2, -23) && solid(1.55, 4.7, -23), 'a booth, and the canopy');
  for (const [x, z] of [[-11.4, 46], [44.8, -28], [52, -23]]) assert.ok(!solid(x, 2, z), `under the roof or lamp at ${x}, ${z}`);
});

test('a road goes on from each end of the Golden Gate Bridge to the ground, no step in it', () => {
  const parts = [...libraryBridges('sanfrancisco', tileOf(37.819766, -122.478551, 14))];
  const bridge = { lat: 37.819766, lon: -122.478551, elevation: 0 }, h = -5.3027 * Math.PI / 180, city = new CitySolids();
  const buildings = parts.map((p) => {
    const { points, ...rest } = facesOf(p.solid, { ...p, raised: p.bridge }), [east, north] = geoToLocal(bridge, p.centre.lat, p.centre.lon);
    return { u: 0.5, v: 0.5, tall: 90, facade: 'plain' as const, wall: [0, 0, 0] as const, roof: [0, 0, 0] as const, points: points.flatMap(([x, y, z]) => [x + east, y, z + north]), ...rest };
  });
  city.add('t', { cover: emptyCover(), buildings }, { x0: -3000, x1: 3000, z0: -3000, z1: 3000 });
  // 4.7 m to the right of its middle, between the lanes' lines, in the bridge's axes.
  const road = (x: number, z: number) => city.topAt(x * Math.cos(h) + z * Math.sin(h), z * Math.cos(h) - x * Math.sin(h), () => 0, 0);
  const south = [[4.7, -1100], [4.7, -1108], [5.3, -1139], [8.4, -1170], [23.4, -1228], [52.6, -1288], [66.6, -1312]].map(([x, z]) => road(x, z));
  const north = [[4.7, 990], [4.7, 1000], [4.7, 1100], [3.4, 1213], [-0.2, 1254], [-31.3, 1359], [-89, 1440]].map(([x, z]) => road(x, z));
  const known = [[63, 63, 62.2, 61.4, 59.7, 57.7, 57], [66.1, 66.2, 67.3, 69.7, 70.5, 73, 75.2]];
  for (const [i, line] of [south, north].entries()) line.forEach((y, k) => assert.ok(Math.abs(y - known[i][k]) < 0.5, `${line.map((v) => v.toFixed(1))}, not ${known[i]}`));
});
