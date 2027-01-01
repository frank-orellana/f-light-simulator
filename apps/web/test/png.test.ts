import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { decodePng } from '../src/render/png.ts';

/** A PNG of these rows, each written with the filter of its number: 0 to 4, one after another. */
function png(width: number, rows: readonly Uint8Array[], size: 3 | 4) {
  const raw = rows.flatMap((row, y) => {
    const kind = y % 5, above = rows[y - 1] as Uint8Array | undefined;
    return [kind, ...row.map((v, i) => {
      const a = i < size ? 0 : row[i - size], b = above?.[i] ?? 0, c = i < size ? 0 : above?.[i - size] ?? 0, p = a + b - c;
      const nearest = [a, b, c].sort((m, n) => Math.abs(p - m) - Math.abs(p - n))[0]; // stable: a before b before c
      return v - [0, a, b, (a + b) >> 1, nearest][kind];
    })];
  });
  const chunk = (name: string, data: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(name, 4);
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const about = Buffer.alloc(13), body = deflateSync(Uint8Array.from(raw)), half = body.length >> 1;
  about.writeUInt32BE(width);
  about.writeUInt32BE(rows.length, 4);
  about[8] = 8;
  about[9] = size === 4 ? 6 : 2;
  const file = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', about), chunk('IDAT', body.subarray(0, half)), chunk('IDAT', body.subarray(half)), chunk('IEND', new Uint8Array())]);
  return new Uint8Array(file).buffer;
}

for (const size of [3, 4] as const) {
  test(`a PNG's pixels are the ones written, the lowest row first (${size} bytes each)`, async () => {
    const width = 7, rows = Array.from({ length: 11 }, (_, y) => Uint8Array.from({ length: width * size }, (_, i) => (i * 37 + y * 91 + i * y * 13) % 256));
    const { rgba, height } = await decodePng(png(width, rows, size));
    assert.equal(height, 11);
    const expected = rows.toReversed().flatMap((row) => Array.from({ length: width }, (_, x) => [...row.subarray(x * size, (x + 1) * size), ...(size === 3 ? [255] : [])]).flat());
    assert.deepEqual([...rgba], expected);
  });
}

test("the trees' pictures are of the kind it reads; any other is refused", async () => {
  for (const name of ['impostor', 'impostor-normal', 'billboards']) {
    const { width, height, rgba } = await decodePng(new Uint8Array(readFileSync(new URL(`../public/trees/${name}.png`, import.meta.url))).buffer);
    assert.equal(rgba.length, 4 * width * height);
  }
  const grey = png(2, [new Uint8Array(8)], 4);
  new Uint8Array(grey)[25] = 0;
  await assert.rejects(decodePng(grey));
  await assert.rejects(decodePng(new ArrayBuffer(50)));
});
