import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isClean, markClean } from '../src/place/cleanPhoto.ts';
import { metresOf } from '../src/place/photoMask.ts';
import { yardPainter, type YardMap } from '../src/place/photoYards.ts';

const N = 256, home = { z: 14, x: 4975, y: 6076 }, metres = metresOf(home), m = (v: number) => v / metres;
const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;
/** Houses of 12 m every 30 m north of the middle, with a street through them, a drive beside one and a marsh; a wood in the south; nothing in the east. */
const STREET = 0.25, DRIVE = [0.3, 0.3 + m(5)] as const, MARSH = box(0.4, 0.1, 0.5, 0.2), WOOD = 0.6, EAST = 0.7;
const houses = Array.from({ length: 400 }, (_, k) => [0.1 + (k % 20) * m(30), 0.1 + Math.floor(k / 20) * m(30)]).filter(([x, y]) => x < 0.5 && y < 0.45 && Math.abs(y - STREET) > m(14)).map(([x, y]) => box(x, y, x + m(12), y + m(12)));
const town: YardMap = { metres, houses, built: houses.map((h) => [h]), open: [[MARSH]], streets: [{ points: [[0, STREET], [EAST, STREET]], half: m(4) }], paths: [], tree: (x, y) => y > WOOD && x < EAST };
const maps = async (t: { x: number; y: number }) => (t.x === home.x && t.y === home.y ? town : undefined);

type Colour = readonly number[];
const SPRING = { yard: [172, 158, 146], wood: [144, 138, 134] }, SUMMER = { yard: [105, 122, 80], wood: [62, 80, 48] }, DESERT = { yard: [196, 150, 118], wood: [185, 142, 110] };
/** What the land cover takes for trees, as photographed: salt marsh on San Francisco Bay, and at the Grand Canyon junipers, dark pines and snow on them. */
const SALT_MARSH = { yard: [172, 158, 146], wood: [121, 122, 105] }, JUNIPERS = { yard: [172, 158, 146], wood: [127, 121, 105] }, PINES = { yard: [172, 158, 146], wood: [82, 81, 77] }, SNOW = { yard: [172, 158, 146], wood: [168, 169, 171] };
const ASPHALT = [150, 151, 153];
const shown = (photo: { yard: Colour; wood: Colour }, u: number, v: number) => (Math.abs(v - STREET) < m(4) || (u > DRIVE[0] && u < DRIVE[1]) ? ASPHALT : v > WOOD && u < EAST ? photo.wood : photo.yard);

function painted(of: { yard: Colour; wood: Colour }, z: number) {
  const photo = async (zoom: number, x: number, y: number) => {
    const rgb = Buffer.alloc(N * N * 3), n = 2 ** (zoom - 14);
    for (let i = 0; i < N * N; i++) { const c = shown(of, (x + (i % N + 0.5) / N) / n - home.x, (y + (Math.floor(i / N) + 0.5) / N) / n - home.y); for (let k = 0; k < 3; k++) rgb[i * 3 + k] = c[k]; }
    return rgb;
  };
  const yards = yardPainter(photo, maps), tiles = new Map<string, Promise<Buffer>>(), n = 2 ** (z - 14);
  const at = async (u: number, v: number) => {
    const x = Math.floor((home.x + u) * n), y = Math.floor((home.y + v) * n), key = `${x}/${y}`;
    if (!tiles.has(key)) tiles.set(key, photo(z, x, y).then(async (rgb) => { await yards.paint(rgb, z, x, y); return rgb; }));
    const rgb = await tiles.get(key)!, to = (Math.floor(((home.y + v) * n - y) * N) * N + Math.floor(((home.x + u) * n - x) * N)) * 3;
    return [...rgb.subarray(to, to + 3)];
  };
  return { at, has: yards.has };
}
/** The mean colour of some hundred places in a box, and how much they differ in green less red. */
async function mean(at: (u: number, v: number) => Promise<number[]>, [u0, v0, u1, v1]: readonly number[]) {
  const all: number[][] = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) all.push(await at(u0 + (u1 - u0) * (i + 0.5) / 20, v0 + (v1 - v0) * (j + 0.5) / 20));
  const colour = [0, 1, 2].map((k) => all.reduce((s, c) => s + c[k], 0) / all.length), greens = all.map(([r, g]) => g - r), middle = greens.reduce((a, b) => a + b) / greens.length;
  return { colour, spread: Math.sqrt(greens.reduce((s, d) => s + (d - middle) ** 2, 0) / greens.length) };
}
/** South of a row of houses, between them and the next. */
const YARD = [0.12, 0.1 + m(13), 0.28, 0.1 + m(29)], UNDER = [0.1, 0.7, 0.4, 0.9];

test('in a photo of early spring yards are grass in patches and a wood\'s ground is darker and warm, at every zoom', async () => {
  for (const z of [14, 16]) {
    const { at } = painted(SPRING, z), yard = await mean(at, YARD), wood = await mean(at, UNDER);
    const [r, g, b] = yard.colour, [R, G, B] = wood.colour;
    assert.ok(g > r + 2 && r > b + 15 && yard.spread > 2, `a yard at z${z}: ${yard.colour}, ${yard.spread}`);
    assert.ok(R + G + B < (r + g + b) * 0.9 && R > B + 12 && G - R < g - r, `a wood at z${z}: ${wood.colour}`);
  }
  const [fine, coarse] = await Promise.all([16, 14].map((z) => mean(painted(SPRING, z).at, UNDER)));
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(fine.colour[k] - coarse.colour[k]) < 3, `${fine.colour} ${coarse.colour}`);
});

test('streets, drives, roofs and marsh keep their photo, and so does what is far from a house and a tree', async () => {
  const { at } = painted(SPRING, 17);
  for (let u = 0.11; u < 0.49; u += 0.013) assert.deepEqual(await at(u, STREET), ASPHALT, 'a street');
  for (let v = 0.12; v < 0.24; v += 0.007) { const c = await at((DRIVE[0] + DRIVE[1]) / 2, v); assert.ok(c.every((value, k) => Math.abs(value - ASPHALT[k]) <= 6), `a drive, not on the map: ${c}`); }
  assert.deepEqual(await at(0.1 + m(6), 0.1 + m(6)), SPRING.yard, 'a roof');
  assert.deepEqual(await at(0.45, 0.15), SPRING.yard, 'a marsh');
  assert.deepEqual(await at(0.85, 0.5), SPRING.yard, 'open land');
});

test('a photo with trees in leaf, of a desert, or with marsh, junipers, dark pines or snow for trees stays as it is', async () => {
  for (const photo of [SUMMER, DESERT, SALT_MARSH, JUNIPERS, PINES, SNOW]) {
    const { at, has } = painted(photo, 15);
    assert.equal(await has(home), false);
    for (let u = 0.11; u < 0.6; u += 0.03) for (const v of [0.12, 0.3, 0.7, 0.9]) assert.deepEqual(await at(u, v), shown(photo, u, v));
  }
});

test('only tiles with yards or woods of early spring say so, and one of before is made again', async () => {
  const { has } = painted(SPRING, 14), fine = (u: number, v: number) => ({ z: 17, x: home.x * 8 + Math.floor(u * 8), y: home.y * 8 + Math.floor(v * 8) });
  assert.deepEqual(await Promise.all([home, { z: 12, x: home.x >> 2, y: home.y >> 2 }, fine(0.2, 0.2), fine(0.95, 0.3), { ...home, x: home.x + 2 }].map(has)), [true, true, true, false, false]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 2]), now = { lawns: true, yards: true };
  assert.deepEqual([isClean(markClean(jpeg, home, now), home, now), isClean(markClean(jpeg, home, { lawns: true }), home, now)], [true, false]);
});
