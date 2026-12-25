import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TileSource } from '../src/sources.ts';
import {
  countLevels, extFor, getTile, isBlankTile, lat2y, levelRange, levelTiles, lon2x, pool, selBBox, sniffImageType,
  tileBBox, tileUrl, tileWgsBBox, validateSel, x2lon, y2lat,
} from '../src/tiles.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const source = (over: Partial<TileSource>) => ({ type: 'xyz', url: '', layers: '', format: '', maxZoom: 19, ...over }) as TileSource;

test('tile math: zoom 0 is the whole Web Mercator world; lon/lat to tile and back', () => {
  const O = 20037508.342789244;
  assert.deepEqual(tileBBox(0, 0, 0), [-O, -O, O, O]);
  assert.deepEqual(tileBBox(1, 1, 0), [0, 0, O, O]);
  near(x2lon(0, 3), -180);
  near(x2lon(8, 3), 180);
  near(y2lat(1, 1), 0);
  near(y2lat(0, 0), 85.0511287798);
  // Boston Logan at zoom 14.
  assert.equal(lon2x(-71.0096, 14), 4960);
  assert.equal(lat2y(42.3656, 14), 6059);
  const [w, s, e, n] = tileWgsBBox(14, 4960, 6059);
  assert.ok(w <= -71.0096 && -71.0096 <= e && s <= 42.3656 && 42.3656 <= n);
});

test('tileUrl: fills an XYZ template; builds a WMS GetMap in EPSG:3857', () => {
  assert.equal(tileUrl(source({ url: 'https://t.test/{z}/{x}/{y}.jpg' }), 5, 9, 12), 'https://t.test/5/9/12.jpg');
  const wms = tileUrl(source({ type: 'wms', url: 'https://w.test/wms?map=a', layers: 'ortho 2024' }), 0, 0, 0);
  assert.ok(wms.startsWith('https://w.test/wms?map=a&SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap'));
  assert.match(wms, /LAYERS=ortho%202024/);
  assert.match(wms, /SRS=EPSG:3857&BBOX=-20037508.342789244,-20037508.342789244,20037508.342789244,20037508.342789244/);
  assert.match(wms, /FORMAT=image%2Fjpeg/);
  assert.match(tileUrl(source({ type: 'wms', url: 'https://w.test/wms', format: 'image/png' }), 0, 0, 0), /wms\?SERVICE=.*FORMAT=image%2Fpng/);
});

test('sniffImageType and extFor: images known by their first bytes', () => {
  assert.equal(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])), 'image/png');
  assert.equal(sniffImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'image/webp');
  assert.equal(sniffImageType(Buffer.from([0x49, 0x49, 0x2a, 0x00])), 'image/tiff');
  assert.equal(sniffImageType(Buffer.from('GIF89a')), 'image/gif');
  assert.equal(sniffImageType(Buffer.from('<html>')), null);
  assert.equal(sniffImageType(Buffer.from([1, 2])), null);
  assert.equal(extFor('image/jpeg'), 'jpg');
  assert.equal(extFor('application/x-protobuf'), 'bin');
});

test('isBlankTile: tiny tiles and JPEGs with an all but empty scan are blank', () => {
  assert.equal(isBlankTile(undefined, 'image/png'), true);
  assert.equal(isBlankTile(Buffer.alloc(500), 'image/png'), true);
  assert.equal(isBlankTile(Buffer.alloc(5000, 7), 'image/png'), false);
  // A JPEG: SOI, a 16-byte APP0, then the scan (SOS) and EOI.
  const jpeg = (scan: Buffer) => Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14),
    Buffer.from([0xff, 0xda, 0x00, 0x08]), Buffer.alloc(6), scan, Buffer.from([0xff, 0xd9]),
  ]);
  assert.equal(isBlankTile(jpeg(Buffer.alloc(3000, 0x55)), 'image/jpeg'), true); // one colour: compresses to nothing
  const noisy = Buffer.alloc(3000);
  let seed = 1;
  for (let i = 0; i < noisy.length; i++) noisy[i] = (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16;
  assert.equal(isBlankTile(jpeg(noisy), 'image/jpeg'), false);
});

test('validateSel: keeps the tiles inside the zoom level, refuses empty or oversized selections', () => {
  assert.deepEqual(validateSel({ z: 2, tiles: [[0, 0], [3, 3], [4, 1], [-1, 0], [1.7, 2.2]] }), { z: 2, tiles: [[0, 0], [3, 3], [1, 2]] });
  for (const bad of [null, {}, { z: 2, tiles: [] }, { z: 1.5, tiles: [[0, 0]] }, { z: 17, tiles: [[0, 0]] }, { z: 1, tiles: [[5, 5]] }]) {
    assert.throws(() => validateSel(bad), (e: { code?: number }) => e.code === 400);
  }
});

test('levelRange, levelTiles and countLevels: a selection at other zoom levels', () => {
  const sel = { z: 2, tiles: [[1, 1], [2, 1]] as [number, number][] };
  assert.deepEqual(levelRange(sel, 0, 30, source({ maxZoom: 18 })), [0, 18]);
  assert.deepEqual(levelRange(sel, 9, 4, source({ maxZoom: 18 })), [4, 4]);
  assert.deepEqual([...levelTiles(sel, 3)], [
    [3, 2, 2], [3, 2, 3], [3, 3, 2], [3, 3, 3], [3, 4, 2], [3, 4, 3], [3, 5, 2], [3, 5, 3],
  ]);
  assert.deepEqual([...levelTiles(sel, 1)], [[1, 0, 0], [1, 1, 0]]);
  assert.deepEqual([...levelTiles(sel, 0)], [[0, 0, 0]]);
  assert.deepEqual(countLevels(sel, 0, 4), { 0: 1, 1: 2, 2: 2, 3: 8, 4: 32 });
});

test('selBBox: the selection\'s bounds in degrees, rounded to 6 places', () => {
  assert.deepEqual(selBBox({ z: 1, tiles: [[0, 0], [1, 1]] }), [-180, -85.051129, 180, 85.051129]);
  assert.deepEqual(selBBox({ z: 1, tiles: [[1, 0]] }), [0, 0, 180, 85.051129]);
});

test('pool: runs every item, at most n at once, results in order', async () => {
  let running = 0, most = 0;
  const out = await pool([5, 1, 4, 2, 3], 2, async (v, i) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, v));
    running--;
    return `${i}:${v * 10}`;
  });
  assert.deepEqual(out, ['0:50', '1:10', '2:40', '3:20', '4:30']);
  assert.equal(most, 2);
  assert.deepEqual(await pool([], 4, async () => 1), []);
});

test('getTile: an image, a missing tile and a page that is not an image (no network: fetch stands in)', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    if (url.includes('/404/')) return new Response(null, { status: 404 });
    if (url.includes('/html/')) return new Response('<html>Quota exceeded</html>', { headers: { 'content-type': 'text/html' } });
    if (url.includes('/403/')) return new Response('no', { status: 403 });
    return new Response(png, { headers: { 'content-type': 'application/octet-stream' } });
  }) as typeof fetch;
  const ok = await getTile(source({ url: 'https://t.test/ok/{z}/{x}/{y}' }), 3, 1, 2);
  assert.deepEqual(ok.status === 'ok' && { ct: ok.ct, bytes: [...ok.buf] }, { ct: 'image/png', bytes: [...png] });
  assert.deepEqual(await getTile(source({ url: 'https://t.test/404/{z}/{x}/{y}' }), 3, 1, 2), { status: 'missing', code: 404 });
  const html = await getTile(source({ url: 'https://t.test/html/{z}/{x}/{y}' }), 3, 1, 2);
  assert.equal(html.status, 'failed');
  assert.match(html.status === 'failed' ? html.error : '', /text\/html: <html>Quota exceeded/);
  assert.deepEqual(await getTile(source({ url: 'https://t.test/403/{z}/{x}/{y}' }), 3, 1, 2), { status: 'failed', error: 'HTTP 403' });
  assert.equal(asked[0], 'https://t.test/ok/3/1/2');
  assert.equal(asked.length, 4);
});

test('a server asked by the ground that a tile covers', () => {
  const url = tileUrl(source({ url: 'https://x/export?bbox={bbox}&size=256,256' }), 14, 4686, 6268);
  const asked = new URL(url).searchParams.get('bbox')!.split(',').map(Number);
  tileBBox(14, 4686, 6268).forEach((v, i) => near(asked[i], v, 1e-3));
});
