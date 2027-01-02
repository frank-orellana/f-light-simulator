import assert from 'node:assert/strict';
import test from 'node:test';
import { buildingsOf } from '../src/place/scannedBlocks.ts';
import { keepRoofs } from '../src/place/roofWitness.ts';
import { owners } from '../src/place/scanModels.ts';
import type { ScanPlan } from '../src/place/scanned.ts';
import { findRoofs, groundUnder, RULES, type LooseScan } from '../src/place/unmarkedRoofs.ts';

const W = 200, H = 200, CELL = 0.5;
/** A made-up scan, 100 m each way, on a slope up to the north; put sets what is in a box, in m. */
function scan(slope = 0) {
  const n = W * H, s: LooseScan = { width: W, height: H, cell: CELL, top: new Float32Array(n).fill(NaN), above: new Uint8Array(n), through: new Uint8Array(n), sum: new Float32Array(n), hits: new Uint16Array(n) };
  const ground = (o: number) => 10 + slope * Math.floor(o / W) * CELL;
  for (let o = 0; o < n; o++) { s.sum[o] = 3 * ground(o); s.hits[o] = 3; }
  const put = (west: number, south: number, east: number, north: number, height: (x: number, z: number) => number, leaves: boolean | number = false) => {
    for (let j = south / CELL; j < north / CELL; j++) for (let i = west / CELL; i < east / CELL; i++) {
      const o = j * W + i, random = (i * 7919 + j * 104729) % 97 / 97;
      s.above[o] = 6; s.through[o] = leaves === true ? 4 : Number(leaves);
      if (!leaves) { s.sum[o] = 0; s.hits[o] = 0; }
      s.top[o] = height(i * CELL, j * CELL) + (leaves ? random * 5 : random * 0.05);
    }
  };
  const has = (f: Float32Array, x: number, z: number) => { const v = f[Math.floor(z / CELL) * W + Math.floor(x / CELL)]; return v === v; };
  return { s, put, has };
}

test('an unmarked scan: a roof is found, flat or pitched; a tree, a fence and a car are not', () => {
  const { s, put, has } = scan();
  put(10, 10, 30, 25, () => 18);
  put(40, 10, 52, 22, (x) => 20 - Math.abs(x - 46) * 0.5);
  put(60, 10, 75, 25, () => 16, true);
  put(10, 40, 60, 40.5, () => 14);
  put(70, 40, 75, 42, () => 11.6);
  const found = findRoofs(s);
  assert.ok(has(found, 20, 17) && has(found, 10.5, 10.5) && has(found, 46, 15) && has(found, 41, 11));
  assert.ok(!has(found, 67, 17) && !has(found, 30, 40.2) && !has(found, 72, 41));
});

test('an unmarked scan: a parked plane is not a building, docked at one or not', () => {
  const { s, put, has } = scan();
  put(5, 60, 95, 85, () => 20);
  // A bridge from the terminal, then body, wings and a tail.
  put(30, 50, 33, 60, () => 15);
  for (const x of [30, 70]) { put(x - 2, 6, x + 2, 50, () => 15.5); put(x - 17, 24, x + 17, 29, () => 13.5); put(x - 6, 6, x + 6, 9, () => 15.5); }
  const found = findRoofs(s);
  assert.ok(has(found, 50, 70) && has(found, 6, 61));
  for (const x of [30, 70]) assert.ok(!has(found, x, 20) && !has(found, x + 10, 26) && !has(found, x, 32));
});

test('the ground goes on under a building', () => {
  const { s, put } = scan(0.2);
  put(30, 30, 60, 60, () => 40);
  const at = groundUnder(s)(90 * W + 90); // 45 m north: 19 m
  assert.ok(Math.abs(at - 19) < 0.8, `${at}`);
});

test('a row of houses on a hill is told apart by its outlines, each with walls down to its lowest ground', () => {
  const { s, put } = scan(0.25);
  put(20, 20, 40, 40, () => 30);
  const top = findRoofs(s), rings = [[[40, 40], [60, 40], [60, 80], [40, 80]], [[60, 40], [79, 40], [79, 80], [60, 80]]] as [number, number][][];
  const plan: ScanPlan = { name: 't', scan: '', credit: '', origin: { lat: 37, lon: -122 }, area: { west: 0, south: 0, east: 100, north: 100 }, unmarked: true, rest: { name: 'Building' }, zones: [] };
  const grid = { ...s, top, latAt: (z: number) => 37 + z / 111000, lonAt: (x: number) => -122 + x / 88000 };
  const owner = owners(top, rings, W, H), houses = buildingsOf(grid, plan, { owner, whole: true });
  assert.equal(buildingsOf(grid, plan).length, 1);
  assert.equal(houses.length, 2);
  // The hill falls 2.5 m from a house's middle to its front.
  for (const h of houses) assert.ok(h.foot && Math.abs(h.foot - 3.7) < 0.6, `${h.foot}`);
});

test('a small building gets its outline\'s walls and one height; an outline with nothing in it is passed over', () => {
  const { s, put, has } = scan();
  // Ragged, leaning, and over its outline by a metre.
  put(19, 19, 31, 31, (x, z) => 18 + 0.1 * x + (Math.floor(z) % 3) * 0.2);
  const top = findRoofs(s), ring = (w: number, so: number, e: number, n: number) => [[w, so], [e, so], [e, n], [w, n]].map(([x, z]) => [x / CELL, z / CELL] as const);
  const of = owners(top, [ring(20, 20, 30, 30), ring(60, 60, 70, 70)], W, H);
  const heights = new Set(Array.from(top).filter((v) => v === v));
  assert.equal(heights.size, 1);
  assert.ok(has(top, 20.2, 20.2) && has(top, 29.8, 29.8) && !has(top, 19.2, 25) && !has(top, 65, 65));
  assert.deepEqual([...new Set(of)].sort(), [0, 1]);
});

test('an unmarked scan: a tower is found however rough its top is and whatever light it lets through; a crane beside it and trees are not', () => {
  const { s, put, has } = scan();
  put(20, 20, 50, 50, (x, z) => 150 + 40 * Math.sin(x * 9) * Math.cos(z * 7), true);
  put(60, 34, 95, 35.5, () => 170);
  put(60, 60, 90, 90, (x, z) => 40 + 5 * Math.sin(x * 9 + z), true);
  const found = findRoofs(s);
  assert.ok(has(found, 35, 35) && has(found, 21, 21) && has(found, 49, 49));
  assert.ok(!has(found, 80, 34.7) && !has(found, 75, 75));
});

/** Heights that no roof has: between -by and by. */
const ragged = (x: number, z: number, by: number) => by * Math.sin(x * 9 + z * 5) * Math.cos(z * 7);

test('an unmarked scan: a tall roof cut up by its machines is found whole; a grove as tall, and what is as cut up but as low as a plane, are not', () => {
  const { s, put, has } = scan();
  // An even corner, and even strips of 4 m between machines; at the east end nothing but machines.
  const roof = (west: number, south: number, high: number) => put(west, south, west + 40, south + 30, (x, z) => high + ((x - west < 11 && z - south < 11) || (x - west < 32 && (z - south) % 10 < 4) ? 0 : ragged(x, z, 2)));
  roof(10, 10, 35);
  put(60, 10, 95, 40, (x, z) => 35 + ragged(x, z, 2));
  roof(10, 60, 16);
  const share = (found: Float32Array, w: number, so: number, e: number, n: number) => { let k = 0, all = 0; for (let z = so; z < n; z++) for (let x = w; x < e; x++) { all++; if (has(found, x, z)) k++; } return k / all; };
  const found = findRoofs(s), before = findRoofs(s, { ...RULES, plane: Infinity, grove: Infinity });
  assert.ok(share(before, 11, 11, 49, 39) < 0.05, `without the rule ${share(before, 11, 11, 49, 39)}`);
  assert.ok(share(found, 11, 11, 49, 39) > 0.95, `tall ${share(found, 11, 11, 49, 39)}`);
  assert.equal(share(found, 60, 10, 95, 40), 0);
  assert.ok(share(found, 11, 61, 49, 89) < 0.05, `low ${share(found, 11, 61, 49, 89)}`);
});

test('an unmarked scan: trees as high as the building that they touch stay trees', () => {
  const { s, put, has } = scan();
  put(20, 20, 50, 50, () => 35);
  put(50, 20, 70, 50, (x, z) => 34 + ragged(x, z, 2), true);
  const found = findRoofs(s);
  assert.ok(has(found, 35, 35) && has(found, 49, 35));
  for (const x of [53, 60, 68]) assert.ok(!has(found, x, 35), `${x}`);
});

test('an unmarked scan: machines at a roof\'s end are of it, cypresses that stop most of the light and stand against it are not', () => {
  const end = (light: number) => { const { s, put, has } = scan(); put(20, 20, 50, 50, () => 35); put(50, 20, 70, 50, (x, z) => 34 + ragged(x, z, 2), light); return has(findRoofs(s), 60, 35); };
  assert.ok(end(1));
  assert.ok(!end(2));
});

test('an unmarked scan: a tower\'s top with nothing even on it is a building where no wood is so high, and not lower', () => {
  const { s, put, has } = scan();
  const top = (west: number, high: number) => put(west, 20, west + 30, 50, (x, z) => high + ((x - west < 10 && z < 32) || z % 10 < 4 ? ragged(x, z, 0.35) : ragged(x, z, 2)));
  top(10, 50);
  top(60, 33);
  const found = findRoofs(s);
  assert.ok(has(found, 15, 25) && has(found, 35, 32));
  assert.ok(!has(found, 65, 25) && !has(found, 85, 32));
});

test('what only the looser rules let in goes if it is green or afloat, unless a map of outlines knows it', async () => {
  const { s, put, has } = scan();
  // Three alike, cut into narrow pieces by machines: on land, in leaves, in water.
  const blocks = [[10, 10], [60, 10], [60, 60]] as const;
  for (const [x, z] of blocks) put(x, z, x + 24, z + 24, (a, b) => 40 + (Math.floor(a / 3) + Math.floor(b / 3)) % 2 * 3);
  for (let o = 0; o < s.hits.length; o++) if (o / W * CELL > 44) { s.hits[o] = 0; s.sum[o] = 0; }
  const late = new Uint8Array(W * H), top = findRoofs(s, RULES, late), all = blocks.map(([x, z]) => has(top, x + 12, z + 12));
  assert.deepEqual(all, [true, true, true]);
  late.fill(1);
  // Twice as large, as only a wide water is one.
  const grid = { ...s, cell: 2 * CELL, latAt: (z: number) => z, lonAt: (x: number) => x }, greenAt = async (z: number, x: number) => (x > 100 && z < 100 ? 0.3 : -0.1);
  const look = async (known?: Uint8Array) => { const t = top.slice(); await keepRoofs({ ...grid, top: t }, late, known, 0, 0, greenAt); return blocks.map(([x, z]) => has(t, x + 12, z + 12)); };
  assert.deepEqual(await look(), [true, false, false]);
  assert.deepEqual(await look(new Uint8Array(W * H).fill(1)), [true, true, false]);
});
