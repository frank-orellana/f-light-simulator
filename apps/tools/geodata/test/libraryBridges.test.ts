import assert from 'node:assert/strict';
import { test } from 'node:test';
import { besideBridge, bridgeOf, bridgeOutlines, libraryBridges, meetingRoads } from '../src/place/libraryBridges.ts';
import { tileOf } from '../src/place/simCore.ts';

type P = [number, number, number];
/** A place in a bridge's own axes (x right, z front) as metres east, up and north of its middle. */
const world = (heading: number, x: number, y: number, z: number): P => {
  const sin = Math.sin(heading * Math.PI / 180), cos = Math.cos(heading * Math.PI / 180);
  return [x * cos + z * sin, y, z * cos - x * sin];
};
/** A level square, 200 m on each side of a bridge's middle line, from z to z + 100. */
const deck = (heading: number, y: number, z: number) => {
  const points = [[-200, z], [200, z], [200, z + 100], [-200, z + 100]].map(([x, q]) => world(heading, x, y, q));
  return { points, triangles: [[0, 1, 2], [0, 2, 3]] as [number, number, number][] };
};
/** What is left: how many m², and whether it still has a place. */
function left(name: string, y: number, z: number) {
  const bridge = bridgeOf(name)!, { points, triangles } = deck(bridge.heading, y, z), cut = besideBridge(bridge, points, triangles), all = [...points];
  for (const [a, b, share] of cut.added) all.push([0, 1, 2].map((k) => all[a][k] + (all[b][k] - all[a][k]) * share) as P);
  const cross = (a: P, b: P, p: P) => (b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0]);
  const corners = cut.triangles.map((t) => t.map((i) => all[i]) as [P, P, P]);
  return {
    area: Math.round(corners.reduce((sum, [a, b, c]) => sum + Math.abs(cross(a, b, c)) / 2, 0)),
    has: (x: number, q: number) => { const p = world(bridge.heading, x, y, q); return corners.some(([a, b, c]) => { const s = [cross(a, b, p), cross(b, c, p), cross(c, a, p)]; return s.every((v) => v > 0) || s.every((v) => v < 0); }); },
  };
}

test('a city\'s own bridge is cut along the library\'s, and stays beside it and past its ends', () => {
  const middle = left('Longfellow-Bridge', 10, 0);
  assert.equal(middle.area, 400 * 100 - 48 * 100);
  assert.ok(!middle.has(3, 41) && !middle.has(-23, 41) && middle.has(25, 41) && middle.has(-25, 41));
  assert.equal(left('Longfellow-Bridge', 10, 300).area, 400 * 100);
});

test('a ramp under a bridge stays where a strip takes only what is higher', () => {
  assert.equal(left('Leonard-P-Zakim-Bunker-Hill-Bridge', 5, -240).area, 400 * 100);
  assert.ok(left('Leonard-P-Zakim-Bunker-Hill-Bridge', 20, -240).area < 400 * 100);
});

test('the railway stays from where it leaves the Longfellow\'s road, which goes on at its sides', () => {
  const rail = left('Longfellow-Bridge', 10, 160);
  assert.ok(rail.has(1, 201) && !rail.has(8, 201) && !rail.has(-8, 201));
});

test('a road that no scan has is told of where it meets the library\'s bridge', () => {
  const bridge = bridgeOf('Leonard-P-Zakim-Bunker-Hill-Bridge')!, [[east, north, off, deck]] = meetingRoads(bridge, bridge), [x, , z] = world(bridge.heading, -35, 0, 219);
  assert.ok(Math.hypot(east - x, north - z) < 0.01);
  assert.deepEqual([off, deck], [-8.6, 13.6]);
});

test('a scan leaves out what is round a bridge, from wherever its metres are counted', () => {
  const near = bridgeOutlines({ lat: 37.819766, lon: -122.478551 })[0], far = bridgeOutlines({ lat: 37.8, lon: -122.478551 })[0];
  assert.ok(Math.abs(Math.hypot(near[1][0] - near[2][0], near[1][1] - near[2][1]) - 48) < 0.01);
  near.forEach(([x, z], i) => assert.ok(Math.abs(far[i][0] - x) < 3 && Math.abs(far[i][1] - z - 0.019766 * 111_000) < 10));
});

test('a tile has the bridges of its own city that are near it', () => {
  const at = (lat: number, lon: number) => ({ z: 14, ...tileOf(lat, lon, 14) });
  assert.ok([...libraryBridges('sanfrancisco', at(37.8198, -122.4786))].length);
  assert.equal([...libraryBridges('boston', at(37.8198, -122.4786))].length, 0);
  assert.equal([...libraryBridges('sanfrancisco', at(37.6, -122.4786))].length, 0);
});

test('the bridge below the Hoover Dam stands in its place there, its road 266 m over the river', () => {
  const parts = [...libraryBridges('hooverdam', tileOf(36.012523, -114.741349, 14))], heights = parts.flatMap(({ solid, centre }) => solid.points.map(([, y]) => y + (centre.elevation ?? 0)));
  assert.ok(parts.length > 1);
  assert.ok(Math.abs(Math.max(...heights) - 1.7 - (197 + 266)) < 1, `${Math.max(...heights)}`);
  assert.ok(Math.min(...heights) > 340); // its feet are in the canyon's walls, not in the river
});
