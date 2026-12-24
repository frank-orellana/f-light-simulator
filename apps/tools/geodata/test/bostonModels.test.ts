import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bostonTiles, dress, parseObj, wallsOf } from '../src/place/bostonModels.ts';
import { facesOf, type Solid } from '../src/place/solid.ts';
import { fromStatePlane, toStatePlane } from '../src/place/statePlane.ts';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;

/** A prism over a ring of corners that goes round clockwise from above, wound as the game's. */
function prism(ring: [number, number][], tall: number, low = -5): Solid {
  const n = ring.length, points = [low, tall].flatMap((y) => ring.map(([x, z]): [number, number, number] => [x, y, z]));
  const triangles: Solid['triangles'] = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; triangles.push([j, i, n + i], [j, n + i, n + j]); }
  for (let i = 2; i < n; i++) triangles.push([0, i - 1, i], [n, n + i, n + i - 1]);
  return { points, triangles };
}
const box = prism([[-10, -6], [-10, 6], [10, 6], [10, -6]], 12);

test('State Plane: the middle of one of the city\'s tiles, there and back', () => {
  const [x, y] = toStatePlane(42.37045, -71.00992);
  assert.ok(Math.abs(x - 788600) < 3 && Math.abs(y - 2960400) < 3, `${x}, ${y}`);
  const back = fromStatePlane(x, y);
  assert.ok(Math.abs(back.lat - 42.37045) < 1e-8 && Math.abs(back.lon + 71.00992) < 1e-8);
});

test('the city\'s tiles under one of the world\'s: downtown', () => {
  assert.deepEqual(bostonTiles({ z: 14, x: 4958, y: 6060 }), ['H_4', 'H_5', 'I_4', 'I_5', 'J_4', 'J_5']);
});

test('a building\'s faces: four walls and a roof, no underside, its foot just under the ground', () => {
  const { points, faces, large, own } = facesOf(box);
  assert.equal(own, 5);
  assert.equal(large, 5);
  assert.equal(Math.min(...points.map((p) => p[1])), -1.2);
  assert.deepEqual(faces.slice(0, own).map((f) => Math.round(f.length)).sort((a, b) => a - b), [0, 12, 12, 20, 20]);
});

test('far away a building that is about a box is one; the points of its own stay', () => {
  const { points, faces, own } = facesOf(box);
  const far = faces.slice(own);
  assert.equal(far.reduce((n, f) => n + f.corners.length / 3, 0), 10);
  const tops = far.flatMap((f) => Array.from(f.corners)).map((i) => points[i][1]);
  assert.ok(Math.abs(Math.max(...tops) - 12) < 1e-6);
});

test('a round tower is one wall all the way round: its faces follow on from each other', () => {
  const ring = Array.from({ length: 24 }, (_, i): [number, number] => [20 * Math.sin(i * Math.PI / 12), 20 * Math.cos(i * Math.PI / 12)]);
  const { faces, own } = facesOf(prism(ring, 80));
  const walls = faces.slice(0, own).filter((f) => f.length > 0), round = 24 * 2 * 20 * Math.sin(Math.PI / 24);
  assert.equal(walls.length, 24);
  for (const f of walls) assert.ok(Math.abs(f.length - round) < 0.01);
  assert.equal(new Set(walls.map((f) => f.start.toFixed(1))).size, 24);
});

test('a small part standing on its own is detail', () => {
  const chimney = prism([[0, 0], [0, 1], [1, 1], [1, 0]], 14, 12.5);
  const both: Solid = {
    points: [...box.points, ...chimney.points],
    triangles: [...box.triangles, ...chimney.triangles.map((t) => t.map((i) => i + box.points.length) as [number, number, number])],
  };
  const { large, own } = facesOf(both);
  assert.equal(large, 5);
  assert.ok(own > large);
});

test('property records: the commonest finish of a parcel, and nothing about whose it is', () => {
  const walls = wallsOf([
    { PID: '0302953010', GIS_ID: '302953000', EXT_FNISHED: 'G - Glass', YR_BUILT: '1987', OWNER: 'SOMEONE' },
    { PID: '0302953012', GIS_ID: '302953000', EXT_FNISHED: 'G - Glass', YR_BUILT: '1987', OWNER: 'SOMEONE' },
    { PID: '0302953014', GIS_ID: '302953000', EXT_FNISHED: '01 - Brick', YR_BUILT: '1987', OWNER: 'SOMEONE' },
  ]);
  assert.deepEqual(walls.get('0302953000'), { finish: 'Glass', year: 1987 });
  assert.ok(!JSON.stringify([...walls]).includes('SOMEONE'));
});

test('walls as recorded; by height and age where nothing is', () => {
  const kind = (finish: string, tall: number, area = 400, year = 0) => dress({ finish, year }, tall, area, 3).facade;
  assert.equal(kind('Glass', 120), 'glass');
  assert.equal(kind('Concr & Glass', 60), 'office');
  assert.equal(kind('Brick/Stone', 15), 'brick');
  assert.equal(kind('Vinyl', 9), 'boards');
  assert.equal(kind('Vinyl', 60), 'office'); // the record is of something else on the parcel
  assert.equal(kind('', 200, 2000, 1990), 'glass');
  assert.equal(kind('Brick', 3), 'plain'); // a monument
  assert.equal(dress(undefined, 15, 300, 0).facade, 'brick');
});

test('Wavefront: corners counted from 1, faces of more than three cut up', () => {
  assert.deepEqual(parseObj('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 5\nvn 0 0 1\nf 1//1 2//1 3//1 4//1 \n'), {
    points: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 5]], triangles: [[0, 1, 2], [0, 2, 3]],
  });
});

test('a small part of a bridge shows from afar if one can fly into it: a pier; a rail does not', () => {
  const pier = prism([[0, 0], [0, 2], [2, 2], [2, 0]], 9), rail = prism([[0, 0], [0, 0.1], [2, 0.1], [2, 0]], 9, 8);
  assert.equal(facesOf(pier, { raised: true }).large, 6);
  assert.equal(facesOf(pier).large, 0); // on a roof
  assert.equal(facesOf(rail, { raised: true }).large, 0);
});
