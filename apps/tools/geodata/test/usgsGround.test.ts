import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floatRows, nearUnitedStates, unpackLzw } from '../src/place/usgsGround.ts';

/** Codes one after the other, the highest bit first, of the width that TIFF has them in. */
function pack(codes: readonly number[]): Uint8Array {
  let bits = '', next = 258, width = 9;
  for (const code of codes) {
    bits += code.toString(2).padStart(width, '0');
    if (code === 256) { next = 258; width = 9; } else width = ++next > 511 ? 10 : 9;
  }
  return Uint8Array.from(bits.match(/.{1,8}/g)!, (b) => parseInt(b.padEnd(8, '0'), 2));
}

test('LZW: strings seen before, one that is only just begun, and the start of longer codes', () => {
  // The TIFF specification's own example.
  assert.deepEqual([...unpackLzw(pack([256, 7, 258, 8, 8, 258, 6, 6, 257]), 9)], [7, 7, 7, 8, 8, 7, 7, 6, 6]);
  const bytes = Array.from({ length: 400 }, (_, i) => (i * 37) % 251);
  assert.deepEqual([...unpackLzw(pack([256, ...bytes, 257]), 400)], bytes);
  assert.throws(() => unpackLzw(pack([256, 300]), 4));
});

test('floats out of differences of their bytes', () => {
  const heights = [0.51, -1.627, 17.47, 8848.5], one = new DataView(new ArrayBuffer(4)), row = (r: number) => {
    const bytes = new Uint8Array(8);
    [0, 1].forEach((i) => { one.setFloat32(0, heights[2 * r + i]); for (let k = 0; k < 4; k++) bytes[2 * k + i] = one.getUint8(k); });
    return bytes.map((b, i) => b - (i ? bytes[i - 1] : 0));
  };
  assert.deepEqual([...floatRows(Uint8Array.from([...row(0), ...row(1)]), 2)], heights.map(Math.fround));
});

test('only the United States are asked', () => {
  assert.ok(nearUnitedStates(42.36, -71.01) && nearUnitedStates(21.3, -157.9) && nearUnitedStates(38.9, -120));
  assert.ok(!nearUnitedStates(47.4, 8.5) && !nearUnitedStates(13.44, -89.05));
});
