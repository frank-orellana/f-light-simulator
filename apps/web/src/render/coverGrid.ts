/** A drawing of what covers a view (cockpitCover.ts): which of its squares are covered whole, and whether a ball is behind such ones only. */
export class CoverGrid {
  /** Sums of the covered squares before each corner, row by row. */
  private readonly sums: Uint32Array;
  readonly wide: number;
  readonly high: number;
  constructor(wide: number, high: number) {
    this.wide = wide;
    this.high = high;
    this.sums = new Uint32Array((wide + 1) * (high + 1));
  }

  /** covered: per square, from the lowest row's left. One counts only if those round it are covered too: its edge may show. */
  set(covered: (at: number) => boolean) {
    const { wide, high, sums } = this;
    for (let j = 0; j < high; j++) {
      for (let i = 0, row = 0; i < wide; i++) {
        let whole = true;
        for (let b = Math.max(j - 1, 0); b <= Math.min(j + 1, high - 1) && whole; b++) {
          for (let a = Math.max(i - 1, 0); a <= Math.min(i + 1, wide - 1) && whole; a++) whole = covered(b * wide + a);
        }
        if (whole) row++;
        sums[(j + 1) * (wide + 1) + i + 1] = sums[j * (wide + 1) + i + 1] + row;
      }
    }
  }

  /** x, y: the ball's middle, -1 to 1 across the squares and up; rx, ry: how far it reaches. What of it is off the squares is out of the picture. Four looks, whatever its size. */
  hides(x: number, y: number, rx: number, ry: number) {
    const { wide, high, sums } = this, row = wide + 1;
    const x0 = Math.max(Math.floor((x - rx + 1) / 2 * wide), 0), x1 = Math.min(Math.ceil((x + rx + 1) / 2 * wide), wide);
    const y0 = Math.max(Math.floor((y - ry + 1) / 2 * high), 0), y1 = Math.min(Math.ceil((y + ry + 1) / 2 * high), high);
    if (!(x0 < x1 && y0 < y1)) return false; // all of it off them: only its way out of view counts
    return sums[y1 * row + x1] - sums[y0 * row + x1] - sums[y1 * row + x0] + sums[y0 * row + x0] === (x1 - x0) * (y1 - y0);
  }
}
