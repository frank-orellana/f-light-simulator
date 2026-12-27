import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDER_ID, BUILDER_VERSION, ftToM, parseBuilderVersion } from '../src/place/manifest.ts';
import { decodeMvtGeometryRings, decodeMvtValue, PbReader } from '../src/place/openFreeMapBuildings.ts';
import { mercatorPixel, TILE, zoomFor } from '../src/place/tiles.ts';

test('mercatorPixel: the world is 256·2^z pixels, (0, 0) at its centre', () => {
  assert.deepEqual(mercatorPixel(0, 0, 0), [128, 128]);
  assert.deepEqual(mercatorPixel(0, -180, 2), [0, 512]);
  const [x, y] = mercatorPixel(85.0511287798, 180, 1);
  assert.equal(x, 512);
  assert.ok(Math.abs(y) < 1e-6);
  assert.equal(TILE, 256);
});

test('zoomFor: the first zoom at least as sharp as wanted, capped at the source\'s deepest', () => {
  // At the equator zoom 0 is ~156 km a pixel, each zoom halves it.
  assert.equal(zoomFor(0, 200000, 19), 0);
  assert.equal(zoomFor(0, 1, 19), 18); // 0.597 m a pixel
  assert.equal(zoomFor(60, 1, 19), 17); // pixels are half as wide at 60°
  assert.equal(zoomFor(0, 0.01, 15), 15);
});

test('manifest: builder versions and feet to metres', () => {
  assert.equal(parseBuilderVersion(BUILDER_ID), BUILDER_VERSION);
  assert.equal(parseBuilderVersion('geodata build-place 3 '), 3);
  assert.equal(parseBuilderVersion('handmade'), 0);
  assert.equal(parseBuilderVersion(null), 0);
  assert.equal(ftToM(100), 30.48);
  assert.equal(ftToM(1), 0.305);
  assert.equal(ftToM(0), 0);
  assert.equal(ftToM(null), null);
  assert.equal(ftToM(undefined), null);
});

test('PbReader: varints, zigzag signed ints, length-delimited bytes and skipping', () => {
  // 300 as a varint; -3 zigzagged (5); 3 bytes "abc"; a fixed32 to skip; then 1.
  const r = new PbReader(Buffer.from([0xac, 0x02, 0x05, 0x03, 0x61, 0x62, 0x63, 1, 2, 3, 4, 0x01]));
  assert.equal(r.varint(), 300);
  assert.equal(r.sint(), -3);
  assert.equal(r.bytes().toString(), 'abc');
  r.skip(5);
  assert.equal(r.varint(), 1);
  assert.equal(r.pos, r.end);
  // Past 28 bits the varint still adds up (no 32-bit overflow).
  assert.equal(new PbReader(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0f])).varint(), 2 ** 32 - 1);
});

test('decodeMvtValue: the MVT value kinds', () => {
  const str = Buffer.from([0x0a, 0x03, ...Buffer.from('yes')]);
  assert.equal(decodeMvtValue(str), 'yes');
  const dbl = Buffer.alloc(9);
  dbl[0] = 0x19; // field 3, wire 1
  dbl.writeDoubleLE(12.5, 1);
  assert.equal(decodeMvtValue(dbl), 12.5);
  assert.equal(decodeMvtValue(Buffer.from([0x20, 0x2a])), 42); // int
  assert.equal(decodeMvtValue(Buffer.from([0x30, 0x03])), -2); // sint
  assert.equal(decodeMvtValue(Buffer.from([0x38, 0x01])), true); // bool
  assert.equal(decodeMvtValue(Buffer.from([])), undefined);
});

test('decodeMvtGeometryRings: MoveTo, LineTo and ClosePath, deltas zigzag encoded', () => {
  const z = (n: number) => (n << 1) ^ (n >> 31);
  const cmd = (id: number, count: number) => (count << 3) | id;
  // A square (2,2)-(6,6), then a second ring starting at (10,10).
  const geom = [
    cmd(1, 1), z(2), z(2),
    cmd(2, 3), z(4), z(0), z(0), z(4), z(-4), z(0),
    cmd(7, 1),
    cmd(1, 1), z(8), z(4),
    cmd(2, 1), z(1), z(1),
    cmd(7, 1),
  ];
  assert.deepEqual(decodeMvtGeometryRings(geom), [
    [[2, 2], [6, 2], [6, 6], [2, 6]],
    [[10, 10], [11, 11]],
  ]);
  // An unknown command stops decoding; a cut-off command keeps what came before.
  assert.deepEqual(decodeMvtGeometryRings([cmd(1, 1), z(1), z(1), cmd(3, 1), z(5), z(5)]), [[[1, 1]]]);
  assert.deepEqual(decodeMvtGeometryRings([cmd(1, 1), z(1)]), []);
});

test('decodeLayers: only the layers asked for, with each feature id, tags, type, geometry and the extent', async () => {
  const { decodeLayers, ringArea } = await import('../src/place/openFreeMapBuildings.ts');
  // A minimal protobuf writer: varints and length-delimited fields.
  const varint = (n: number) => { const out: number[] = []; do { out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0)); n >>>= 7; } while (n); return out; };
  const field = (no: number, wire: number, body: number[]) => [...varint((no << 3) | wire), ...(wire === 2 ? varint(body.length) : []), ...body];
  const text = (s: string) => [...Buffer.from(s, 'utf8')];
  const zig = (n: number) => (n << 1) ^ (n >> 31);
  const double = (v: number) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return [...b]; };
  // A square: MoveTo(0,0), LineTo three corners, ClosePath.
  const square = [9, 0, 0, (3 << 3) | 2, zig(10), 0, 0, zig(10), zig(-10), 0, 15];
  const feature = (id: number | undefined, tags: number[], type = 3) => [
    ...(id === undefined ? [] : field(1, 0, varint(id))), ...field(2, 2, tags.flatMap(varint)), ...field(3, 0, varint(type)), ...field(4, 2, square.flatMap(varint)),
  ];
  const layer = (name: string, keys: string[], values: number[][], features: number[][], extent?: number) => [
    ...field(1, 2, text(name)), ...features.flatMap((f) => field(2, 2, f)), ...keys.flatMap((k) => field(3, 2, text(k))),
    ...values.flatMap((v) => field(4, 2, v)), ...(extent ? field(5, 0, varint(extent)) : []),
  ];
  const tile = Buffer.from([
    ...field(3, 2, layer('building', ['render_height'], [field(3, 1, double(12.5))], [feature(7, [0, 0]), feature(undefined, [])], 8192)),
    ...field(3, 2, layer('aeroway', ['class'], [field(1, 2, text('taxiway'))], [feature(undefined, [0, 0])])),
    ...field(3, 2, layer('water', [], [], [feature(1, [])])),
  ]);
  const layers = decodeLayers(tile, ['building', 'aeroway']);
  assert.deepEqual([...layers.keys()], ['building', 'aeroway'], 'water was not asked for');
  const buildings = layers.get('building')!;
  assert.equal(buildings.extent, 8192);
  assert.equal(buildings.features[0].id, 7);
  assert.equal(buildings.features[0].tags.get('render_height'), 12.5);
  assert.equal(buildings.features[0].type, 3);
  assert.deepEqual(buildings.features[0].geom, square);
  assert.equal(buildings.features[1].id, undefined, 'no id in the tile');
  const aeroway = layers.get('aeroway')!;
  assert.equal(aeroway.extent, 4096, 'the default extent');
  assert.equal(aeroway.features[0].tags.get('class'), 'taxiway');
  // Tile space has y down: this square turns clockwise on screen, an outer ring.
  assert.equal(ringArea([[0, 0], [10, 0], [10, 10], [0, 10]]), 100);
  assert.equal(ringArea([[0, 0], [0, 10], [10, 10], [10, 0]]), -100, 'a hole');
});
