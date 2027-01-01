import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CitySolids } from '@f-light/core/citySolids';
import { emptyCover } from '@f-light/core/cityModels';
import { MeshoptSimplifier } from 'meshoptimizer';
import type { CityPart } from '../src/place/cityTiles.ts';
import { landmark } from '../src/place/washingtonLandmarks.ts';
import { box, stack } from './rings.ts';
import { facesOf, type Solid } from '../src/place/solid.ts';

/** More than nothing where the faces look out. */
const volume = ({ points, triangles }: Solid) => triangles.reduce((sum, [a, b, c]) => {
  const [p, q, r] = [points[a], points[b], points[c]];
  return sum - (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
}, 0);

/** What of these parts a flight runs into, as the game has them. */
async function solids(parts: readonly CityPart[]) {
  await MeshoptSimplifier.ready;
  const city = new CitySolids(), out = { depth: 0, normal: [0, 0, 0] as [number, number, number] };
  const buildings = parts.map((p) => {
    const { points, ...rest } = facesOf(p.solid, p);
    return { u: 0.5, v: 0.5, tall: Math.max(...points.map((q) => q[1])), facade: 'plain' as const, wall: [0, 0, 0] as const, roof: [0, 0, 0] as const, points: points.flat(), ...rest };
  });
  city.add('t', { cover: emptyCover(), buildings }, { x0: -500, x1: 500, z0: -500, z1: 500 });
  return (x: number, y: number, z: number) => city.wayOut([x, y, z], out, () => 0, 0);
}

test('a block of rings is closed and turned out', () => {
  assert.equal(Math.round(volume(stack([{ y: 1, ring: box(2, 3, 10, -4) }, { y: 6, ring: box(2, 3, 10, -4) }]))), 120);
});

test('the Lincoln Memorial: a drone fits between its columns, which show on every graphics level, and it is simple far away', async () => {
  await MeshoptSimplifier.ready;
  const parts = landmark('lincolnMemorial'), all = parts.flatMap((p) => p.solid.points);
  assert.equal(Math.max(...all.map((p) => p[1])).toFixed(1), '34.1');
  // Its east front, at the tops of the shafts: twelve of them, with a gap of more than 2 m between each two.
  const front = all.filter(([x, y]) => x > -78.6 && x < -74.6 && y > 22.8 && y < 23.065).map((p) => p[2]).sort((a, b) => a - b);
  assert.equal(front.filter((v, i) => i > 0 && v - front[i - 1] > 2).length, 11);
  for (const p of parts) { const { large, own } = facesOf(p.solid, p); assert.equal(large, own); }
  const [near, far] = triangles(parts);
  assert.ok(near < 11_000 && far < 500, `${near} near by, ${far} far away`);
});

test('the Lincoln Memorial is solid where it looks it: its columns, its walls and the statue, but not between them', async () => {
  const at = await solids(landmark('lincolnMemorial'));
  const solid = (east: number, up: number, north: number) => at(east - 93.6, up + 2.9, north);
  for (const up of [8.4, 13, 19]) for (let i = 0; i < 12; i++) {
    const north = 5 * i - 27.5;
    assert.ok(solid(16.9, up, north), `column ${i} at ${up} m`);
    if (i) assert.ok(!solid(16.9, up, north - 2.5), `the gap before column ${i} at ${up} m`);
  }
  assert.ok(solid(0, 10, 21.8) && solid(-11.7, 10, 15) && solid(10, 10, -15) && solid(-5, 9, 0), 'the hall\'s walls, and what the statue sits on');
  // In by the door, up under the ceiling, and between two of the inner columns into the chambers beside.
  for (let east = 30; east > 0; east -= 0.25) assert.ok(!solid(east, 13, 0), `the way in, ${east} m east`);
  for (let up = 8; up < 25.9; up += 0.25) assert.ok(!solid(2.4, up, 0) && !solid(2.4, up, 15), `the chambers at ${up} m`);
  for (const up of [8, 8.4, 13, 19, 21.8, 22.3, 22.8, 24]) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) assert.ok(solid(3.84 * i - 7.16, up, 9.2 * s), `the inner column ${i} at ${up} m`);
  for (const gap of [-9, -5.24, -1.4, 2.44, 6.2]) for (let north = -20; north <= 20; north += 0.25) if (Math.abs(north) > 3) assert.ok(!solid(gap, 15, north), `between the inner columns, ${gap} m east, ${north} m north`);
  assert.ok(solid(0, 26.1, 0) && solid(0, 23, 14.5) === false && solid(15, 23, 0) && solid(10, 23, 0), 'the ceiling, and the beams round the hall');
  assert.ok(solid(31, 4, 13.1) && solid(34.5, 4, -13.1), 'the walls beside the lower stairs, and the blocks under the urns');
  // Up the stairs: solid at every place, a step higher at most, with nothing over them.
  let height = -3, landing = 0;
  for (let east = 80; east > 17.5; east -= 0.25) {
    let up = 12;
    while (up > -3 && !solid(east, up, 0)) up -= 0.05;
    assert.ok(up >= height - 0.051 && up - height < (height < -2.5 ? 3 : 0.36), `${east} m east: ${height} to ${up} m`);
    if (Math.abs(up - 4.65) < 0.06) landing += 0.25;
    height = up;
  }
  assert.ok(height > 7.4 && landing > 4, `two flights, a landing of ${landing} m between them`);
});

test('the Jefferson Memorial: in by the portico, round the statue and out by the side, its columns and walls solid', async () => {
  const at = await solids(landmark('jeffersonMemorial')), solid = (east: number, up: number, north: number) => at(east, up - 1.2, north - 57);
  for (let north = 60; north > 3; north -= 0.25) assert.ok(!solid(0, 12, north), `the way in, ${north} m north`);
  for (let east = 3; east < 40; east += 0.25) assert.ok(!solid(east, 12, 2.6), `the way out, ${east} m east`);
  for (let i = 0; i < 8; i++) assert.ok(solid(3.68 * (i - 3.5), 12, 29.2), `the portico's column ${i}`);
  assert.ok(solid(10.5, 12, 10.5) && solid(0, 10, 0) && solid(0, 30, 0), 'the wall, the statue and the dome');
  assert.ok(solid(20, 4, -15), 'the round steps');
  for (let a = 0.5; a < 1.1; a += 0.02) assert.ok(solid(14.7 * Math.cos(a), 12, 14.7 * Math.sin(a)), `the room's wall at ${a}`);
  assert.ok(volume(landmark('jeffersonMemorial')[1].solid) > 0, 'turned out');
  for (let i = 0; i < 26; i++) { const a = Math.PI / 180 * (136 + 268 * i / 25); assert.ok(solid(21 * Math.cos(a), 12, 21 * Math.sin(a)), `the ring's column ${i}`); }
});

/** Triangles near by and far away, all parts together. */
const triangles = (parts: readonly CityPart[]) => parts.map((p) => facesOf(p.solid, p)).reduce(([near, far], { faces, own }) =>
  faces.reduce(([n, f], face, i): [number, number] => i < own ? [n + face.corners.length / 3, f] : [n, f + face.corners.length / 3], [near, far]), [0, 0] as [number, number]);

test('the Capitol: as high as published, light enough, and solid where it looks it', async () => {
  const at = await solids(landmark('capitol')), solid = (east: number, up: number, north: number) => at(east + 92, up - 13.2, north);
  const [near, far] = triangles(landmark('capitol'));
  assert.ok(near < 11_000 && far < 500, `${near} near by, ${far} far away`);
  // Freedom's top is 288 ft over the paving in front, which is 26.9 m from the sea.
  assert.ok(Math.abs(Math.max(...landmark('capitol').flatMap((p) => p.solid.points.map((q) => q[1]))) + 13.2 - 26.9 - 87.8) < 0.2);
  assert.ok(solid(0.6, 80, 0) && solid(0.6, 112, 0) && solid(0.6, 60, 0) && solid(0.6, 49, 39) && solid(0, 48, 88), 'the dome, Freedom, the drum, a small dome, a wing\'s roof');
  assert.ok(!solid(0.6, 70, 25) && !solid(30, 60, 0), 'the air beside the dome');
  // Between the gable's columns, but not through one, and not through the wall behind them.
  for (let i = 0; i < 8; i++) assert.ok(solid(36.4, 38, 23 * i / 7 - 11.5), `the portico's column ${i}`);
  for (let east = 45; east > 29; east -= 0.25) assert.ok(!solid(east, 38, 0), `the way in, ${east} m east`);
  assert.ok(solid(27.7, 38, 6));
  for (const n of [-1, 1]) {
    assert.ok(solid(30, 40, n * 100) && solid(-45, 26, n * 27) && !solid(-45, 30, n * 27), 'a wing, and the terrace on the west');
    // Up the great stairs from the Mall, and up those of the wing: a step higher at most.
    for (const [from, to, north] of [[-101, -60, 26.8], [64, 45, 88.75]]) {
      let height = NaN;
      for (let t = 0; t <= 1; t += 0.005) {
        let up = 36;
        while (up > 12 && !solid(from + (to - from) * t, up, n * north)) up -= 0.05;
        assert.ok(!(up - height > 0.75) && !(height - up > 0.06), `${from + (to - from) * t} m east: ${height} to ${up} m`);
        height = up > 12.1 ? up : NaN;
      }
      assert.ok(height > 26, `up to ${height} m`);
    }
  }
});

test('the White House: light enough, solid where it looks it, and open under its porticoes', async () => {
  // From the middle of the house, m; up from the sea.
  const at = await solids(landmark('whiteHouse')), solid = (east: number, up: number, north: number) => at(east, up - 16.4, north + 20);
  const [near, far] = triangles(landmark('whiteHouse'));
  assert.ok(near < 10_000 && far < 200, `${near} near by, ${far} far away`);
  assert.ok(solid(0, 25, 5) && solid(20, 32, 0) && solid(0, 35, 5) && solid(0, 37, 5) && !solid(24, 35, 5), 'the house, its roof, the third floor and what is on it');
  for (const e of [-6.7, -2.4, 2.4, 6.7]) assert.ok(solid(e, 26, 29.45), `the north portico's column ${e}`);
  for (let north = 35; north > 18; north -= 0.25) assert.ok(!solid(0, 26, north), `in between the north portico's columns, ${north} m north`);
  for (let east = -12; east < 12; east += 0.25) assert.ok(!solid(east, 26, 23.4), `through under it from the side, ${east} m east`);
  assert.ok(solid(0, 34, 25) && solid(0, 26, 16.5), 'its gable, and the wall behind it');
  // The bow: its columns stand on a circle, and one flies between them and the round wall, over and under the balcony.
  const round = (r: number, a: number): [number, number] => [r * Math.sin(a), -6.8 - r * Math.cos(a)];
  for (const up of [22, 24.5, 28.5]) {
    for (let a = -1.1; a < 1.1; a += 0.05) { const [e, n] = round(6.8, a); assert.ok(!solid(e, up, n), `behind the bow's columns at ${a}, ${up} m up`); }
    let columns = 0, was = false;
    for (let a = -1.28; a < 1.28; a += 0.01) { const [e, n] = round(8.35, a), is = solid(e, up, n); if (is && !was) columns++; was = is; }
    assert.equal(columns, 6);
  }
  assert.ok(solid(0, 26.2, -13.6) && solid(0, 20, -14) && solid(0, 24, -11), 'the balcony, the porch under it and the round wall');
  // Up the stairs beside it, a step higher at most.
  for (const s of [-1, 1]) {
    let height = 16.4;
    for (let a = 0.29; a < 1.14; a += 0.005) {
      const [e, n] = round(10, s * a);
      let up = 24;
      while (up > 16 && !solid(e, up, n)) up -= 0.05;
      assert.ok(up > height - 0.051 && up - height < 0.5, `at ${a}: ${height} to ${up} m`);
      height = up;
    }
    assert.ok(height > 19.8, `up to ${height} m`);
  }
  assert.ok(solid(-95, 20, -15) && solid(76, 20, 0) && solid(-40, 20, 3) && solid(45, 20, 3), 'the wings, and the colonnades to them');
});

test('the World War II Memorial: light enough, 56 pillars, and one flies in between them and through its arches', async () => {
  // Along the memorial, which is turned a little; up from the sea.
  const at = await solids(landmark('wwiiMemorial')), turn = 0.94 * Math.PI / 180;
  const solid = (east: number, up: number, north: number) => at(east * Math.cos(turn) - north * Math.sin(turn), up - 0.7, east * Math.sin(turn) + north * Math.cos(turn));
  const [near, far] = triangles(landmark('wwiiMemorial'));
  assert.ok(near < 13_000 && far < 300, `${near} near by, ${far} far away`);
  for (const s of [-1, 1]) {
    // Along the half circle at the height of their tops, and through the opening in each of them.
    const round = (a: number): [number, number] => [33 * Math.sin(a), s * (24.2 + 33 * Math.cos(a))];
    let pillars = 0, was = false;
    for (let a = -1.5; a < 1.5; a += 0.002) { const [e, n] = round(a), is = solid(e, 7.3, n) && Math.abs(e) > 5; if (is && !was) pillars++; was = is; }
    assert.equal(pillars, 28);
    for (let i = 0; i < 14; i++) { const [e, n] = round((10.15 + 5.385 * i) * Math.PI / 180); assert.ok(!solid(e, 5, n), `through pillar ${i}`); }
    for (const [e, n] of [[1, 0], [0, 1]]) for (let t = -8; t <= 8; t += 0.25) assert.ok(!solid(t * e, 7, s * (55 + t * n)), `through the pavilion, ${t} m from its middle`);
    assert.ok(solid(2.9, 7, s * 57.9) && solid(2.5, 15, s * 55) && solid(3, 12, s * 52), 'its piers, its roof and the wall over its arch');
    assert.ok(solid(20, 1.6, s * (24.2 + 23)) && solid(50, 3, s * 23) && solid(-36, 4, s * 24) && !solid(0, 1.2, s * 40), 'the ramp, the wall of the entrance, a corner\'s block, and the open plaza');
  }
  assert.ok(solid(-43.3, 2.8, 0) && !solid(-42, 2.8, 0), 'the Freedom Wall');
});

/** Solid or not at a place counted from a landmark's own point, m. */
const around = async (name: Parameters<typeof landmark>[0]) => solids(landmark(name));

test('the Natural History museum: its dome as wide and as high as the scan has it, its portico open', async () => {
  const parts = landmark('naturalHistoryMuseum'), at = await around('naturalHistoryMuseum'), a = 0.92 * Math.PI / 180;
  // East and north of the dome's middle along the building's own walls; up from the lawn, 3 m over the sea.
  const solid = (east: number, up: number, north: number) => at(east * Math.cos(a) - north * Math.sin(a) + 61, up, east * Math.sin(a) + north * Math.cos(a) - 79);
  const [near, far] = triangles(parts);
  assert.ok(near < 10_000 && far < 450, `${near} near by, ${far} far away`);
  assert.ok(Math.abs(Math.max(...parts.flatMap((p) => p.solid.points.map((q) => q[1]))) - 51) < 0.5);
  for (const s of [-1, 1]) assert.ok(solid(13 * s, 38, 0) && !solid(14.5 * s, 38, 0) && solid(0, 38, 13 * s) && !solid(0, 41, 14.5 * s), 'the dome, 27 m wide');
  for (let i = 0; i < 6; i++) assert.ok(solid(4.4 * i - 11, 15, -28.9), `the portico's column ${i}`);
  for (let north = -40; north < -26; north += 0.25) assert.ok(!solid(0, 17, north), `in between two columns, ${north} m north`);
  assert.ok(solid(50, 20, 0) && solid(-50, 20, 0) && solid(40, 25, 40) && solid(110, 15, 40) && !solid(50, 35, 0) && !solid(100, 15, -5), 'the wings, and the air over and beside them');
});

test('the National Archives: columns with air behind them on every side', async () => {
  const at = await around('nationalArchives'), solid = (east: number, up: number, north: number) => at(east, up, north + 62), [near, far] = triangles(landmark('nationalArchives'));
  assert.ok(near < 9000 && far < 450, `${near} near by, ${far} far away`);
  for (const north of [-41.7, 41.8]) for (let i = 0; i < 8; i++) assert.ok(solid(3.714 * i - 13, 15, north), `column ${i}, ${north} m north`);
  for (const s of [-1, 1]) assert.ok(solid(54.1 * s, 15, 18.3) && !solid(54.1 * s, 15, 16.45) && solid(48 * s, 15, 0) && !solid(20.6 * s, 15, -34.4) && solid(18.75 * s, 15, -34.4), 'the sides\' columns');
  assert.ok(solid(0, 45, 0) && !solid(41, 45, 0) && !solid(0, 50, 0) && !solid(0, 34, -35), 'the block on top, in two steps');
});

test('the National Gallery\'s East Building: sharp towers, a way in under the beam between them', async () => {
  const at = await around('nationalGalleryEast'), solid = (east: number, up: number, north: number) => at(east, up, north + 45), [near, far] = triangles(landmark('nationalGalleryEast'));
  assert.ok(near < 1000 && far < 250, `${near} near by, ${far} far away`);
  assert.ok(solid(-46, 30, 29) && solid(-46, 30, -17) && solid(19, 30, 6) && solid(0, 30, -23) && solid(50, 30, -20), 'the towers and the blade');
  for (let east = -66; east < -48.5; east += 0.25) assert.ok(!solid(east, 5, 5), `the way in, ${east} m east`);
  assert.ok(solid(-50, 13, 5) && !solid(-50, 25, 5) && !solid(-20, 27, 0), 'the beam, and the air over it and over the hall');
  assert.ok(solid(-122.5, 1, 0.5), 'the largest pyramid, in the plaza');
  for (let east = -105; east < -62; east += 0.5) for (let north = -20; north <= 20; north++) assert.ok(!solid(east, 1, north), `4th Street, ${east} m east, ${north} m north`);
});
