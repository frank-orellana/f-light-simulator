import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const cache = mkdtempSync(join(tmpdir(), 'clean-'));
process.env.F_LIGHT_BUILD_CACHE = cache;
after(() => rmSync(cache, { recursive: true, force: true }));
const { isClean, markClean, photoCleaner } = await import('../src/place/cleanPhoto.ts');
const { distance, spread } = await import('../src/place/photoMask.ts');
const { encodeTerrain, tileBounds } = await import('../src/place/simCore.ts');

// A vector tile, as small as one can be: [layer, features of type, geometry (0..1 of the tile) and tags].
const varint = (v: number): number[] => (v > 127 ? [v & 127 | 128, ...varint(v >>> 7)] : [v]);
const field = (n: number, bytes: number[]) => [...varint(n << 3 | 2), ...varint(bytes.length), ...bytes];
const text = (s: string) => [...Buffer.from(s)];
type Shape = { type: 2 | 3; points: [number, number][]; tags: Record<string, string> };
function layer(name: string, shapes: Shape[]) {
  const words = [...new Set(shapes.flatMap((s) => Object.entries(s.tags).flat()))], zig = (v: number) => (v << 1) ^ (v >> 31);
  return field(3, [...field(1, text(name)), ...shapes.flatMap(({ type, points, tags }) => {
    const at = points.map((p) => p.map((v) => Math.round(v * 4096))), geom = [1 << 3 | 1, zig(at[0][0]), zig(at[0][1]), at.length - 1 << 3 | 2];
    for (let i = 1; i < at.length; i++) geom.push(zig(at[i][0] - at[i - 1][0]), zig(at[i][1] - at[i - 1][1]));
    if (type === 3) geom.push(1 << 3 | 7);
    return field(2, [...field(2, Object.entries(tags).flatMap(([k, v]) => [...varint(words.indexOf(k)), ...varint(words.indexOf(v))])), 3 << 3, type, ...field(4, geom.flatMap((v) => varint(v)))]);
  }), ...words.flatMap((w) => field(3, text(w))), ...words.flatMap((w) => field(4, field(1, text(w))))]);
}

test('a river without the photo of our bridge, with that of the one we have no model of', async () => {
  const home = { z: 14, x: 4957, y: 6059 }, b = tileBounds(home), metres = (b.east - b.west) * 111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180);
  // The river from west to east, a bridge from north to south at a quarter (ours) and at three quarters.
  const river: Shape = { type: 3, points: [[-0.01, 0.3], [1.01, 0.3], [1.01, 0.7], [-0.01, 0.7]], tags: { class: 'river' } };
  const bridge = (x: number): Shape => ({ type: 2, points: [[x, 0.1], [x, 0.9]], tags: { class: 'primary', brunnel: 'bridge' } });
  const pbf = Buffer.from([...layer('water', [river]), ...layer('transportation', [bridge(0.25), bridge(0.75)])]);
  for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
    mkdirSync(join(cache, 'openfreemap', '14', String(home.y + dy)), { recursive: true });
    writeFileSync(join(cache, 'openfreemap', '14', String(home.y + dy), `${home.x + dx}.pbf`), dx || dy ? Buffer.alloc(0) : pbf);
  }
  const wide = 10, long = 0.4 * metres, mercator = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * (home.y + y) / 2 ** 14))) * 180 / Math.PI;
  const ours = {
    centre: { lat: mercator(0.5), lon: b.west + 0.25 * (b.east - b.west) },
    solid: { points: [[-wide, 20, -long], [wide, 20, -long], [wide, 20, long], [-wide, 20, long]] as [number, number, number][], triangles: [[0, 2, 1], [0, 3, 2]] as [number, number, number][] },
  };
  const terrain = encodeTerrain(1, 1000, [{ size: 3, heights: new Float32Array(9).fill(1) }]);

  const LAND = 120, WATER = 40, DECK = 200, here = (tile: { x: number; y: number }) => tile.x === home.x && tile.y === home.y;
  const photo = () => {
    const rgb = Buffer.alloc(256 * 256 * 3);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const x = (i + 0.5) / 256, y = (j + 0.5) / 256, deck = y > 0.1 && y < 0.9 && [0.25, 0.75].some((at) => Math.abs(x - at) * metres < 12);
      rgb.fill(deck ? DECK : y > 0.3 && y < 0.7 ? WATER : LAND, (j * 256 + i) * 3, (j * 256 + i) * 3 + 3);
    }
    return rgb;
  };
  const clean = photoCleaner({ bridges: async (t) => (here(t) ? [ours] : []), terrain: async () => terrain }, async (_z, x, y) => (here({ x, y }) ? photo() : undefined), async () => {}, undefined, undefined, { paint: async () => {}, has: async () => false });
  const rgb = photo();
  await clean(rgb, home.z, home.x, home.y);
  const at = (x: number, y: number) => rgb[(Math.floor(y * 256) * 256 + Math.floor(x * 256)) * 3];
  assert.ok(Math.abs(at(0.25, 0.5) - WATER) < 4, `ours, over water: ${at(0.25, 0.5)}`);
  assert.equal(at(0.75, 0.5), DECK, 'the other keeps its photo');
  assert.ok(at(0.25, 0.2) < LAND && at(0.25, 0.2) > 0.6 * LAND, `the ground under ours is in its shade: ${at(0.25, 0.2)}`);
  assert.equal(at(0.5, 0.1), LAND, 'the ground elsewhere stays');
  assert.equal(at(0.5, 0.96), LAND);

  // A finer tile has the same colours.
  const fine = Buffer.alloc(256 * 256 * 3, DECK);
  await clean(fine, 16, home.x * 4 + 1, home.y * 4 + 2);
  assert.ok(Math.abs(fine[(20 * 256 + 5) * 3] - WATER) < 4);
});

test('colours spread to where there are none, the nearest most', () => {
  const side = 6, sum = new Float32Array(side * side * 4);
  sum.set([100 * 64, 0, 0, 64], 0);
  sum.set([200 * 64, 0, 0, 64], (side * side - 1) * 4);
  const c = spread(sum, side);
  assert.equal(c[0], 100);
  assert.equal(c[(side * side - 1) * 3], 200);
  assert.ok(c[(side + 1) * 3] < c[(4 * side + 4) * 3], 'nearer to one than to the other');
});

test('distances, and the note in a cleaned photo', () => {
  const mask = new Uint8Array(25);
  mask[12] = 1;
  const d = distance(mask, 5);
  assert.deepEqual([d[12], d[13], Math.round(d[0] * 100)], [0, 1, 283]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 2]);
  assert.ok(isClean(markClean(jpeg)) && !isClean(jpeg));
});
