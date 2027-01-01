// What differs between two pictures, in numbers: how much, the largest single change and where, and which way the colours went.

/** Pictures are compared at this size: one pixel is 4 x 4 of a picture of 1280 x 720, which evens out their noise. */
export const SMALL = { width: 320, height: 180 };
/** A pixel differs when a colour of it does by more than this, of 255. */
const DIFFERS = 10;
/** Two pictures are the same up to this share of differing pixels, as long as no single change is larger than `patch`: some 16 x 16 pixels of 1280 x 720, 6 m at 300 m.
 * The same version twice gave up to 0.047 % and 9 of the small pixels (Boston downtown, of ten views, 2027-01-01). */
export const SAME = { share: 0.001, patch: 16 / (SMALL.width * SMALL.height) };

export interface Difference {
  /** Of all pixels, 0 to 1. */
  share: number;
  /** The largest single change: its share of the picture, and its box in shares of the picture's width and height. */
  patch: number;
  box: { left: number; top: number; right: number; bottom: number };
  /** How much redder, greener and bluer the differing pixels became on average, of 255. */
  colour: [number, number, number];
}

/** `a` and `b`: red, green and blue of each pixel, row by row. */
export function difference(a: Uint8Array, b: Uint8Array, width: number, height: number): Difference {
  const open = new Uint8Array(width * height), sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < open.length; i++) {
    const by = [0, 1, 2].map((c) => b[i * 3 + c] - a[i * 3 + c]);
    if (!by.some((d) => Math.abs(d) > DIFFERS)) continue;
    open[i] = 1;
    count++;
    by.forEach((d, c) => sum[c] += d);
  }
  let most = 0, box = { left: 0, top: 0, right: 0, bottom: 0 };
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) continue;
    const stack = [start];
    let n = 0, left = width, top = height, right = 0, bottom = 0;
    open[start] = 0;
    while (stack.length) {
      const i = stack.pop()!, x = i % width, y = (i - x) / width;
      n++;
      left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      for (const [next, there] of [[i - 1, x > 0], [i + 1, x < width - 1], [i - width, y > 0], [i + width, y < height - 1]] as const) {
        if (there && open[next]) { open[next] = 0; stack.push(next); }
      }
    }
    if (n > most) { most = n; box = { left: left / width, top: top / height, right: right / width, bottom: bottom / height }; }
  }
  return { share: count / open.length, patch: most / open.length, box, colour: sum.map((s) => Math.round(s / (count || 1))) as [number, number, number] };
}

export const isSame = ({ share, patch }: Difference) => share <= SAME.share && patch <= SAME.patch;
