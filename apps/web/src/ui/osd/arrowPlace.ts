/** A box, px from the top left of the arrow's area. */
export interface Box { left: number; top: number; right: number; bottom: number }

const EDGE = 0.9; // how far out the arrow sits, as a share of the half area

/**
 * Where the edge arrow goes in an area of width × height: out from its middle towards a bearing
 * (rad, 0 up, positive right; stretched to the area's shape, so 45° is its corner). Where something
 * covers that place it slides back towards the middle until clear, so its direction stays.
 * half: half the arrow's size. angle: its turn, degrees clockwise from pointing right.
 */
export function placeArrow(bearing: number, width: number, height: number, covers: readonly Box[], half: number) {
  const sin = Math.sin(bearing), cos = Math.cos(bearing), out = EDGE / Math.max(Math.abs(sin), Math.abs(cos));
  const cx = width / 2, cy = height / 2, dx = sin * out * cx, dy = -cos * out * cy;
  // The shares of the way out (0 the middle, 1 the edge) at which each cover lies over the arrow.
  const spans = covers.map((c) => {
    const [x0, x1] = between(cx, dx, c.left - half, c.right + half), [y0, y1] = between(cy, dy, c.top - half, c.bottom + half);
    return [Math.max(x0, y0), Math.min(x1, y1)] as const;
  }).filter(([from, to]) => from < to);
  let t = 1;
  for (let hit; t > 0 && (hit = spans.find(([from, to]) => from < t && t <= to));) t = Math.max(0, hit[0]);
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) * 180 / Math.PI };
}

/** The shares t at which start + t·step lies between low and high. */
function between(start: number, step: number, low: number, high: number): [number, number] {
  if (step === 0) return start > low && start < high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (low - start) / step, b = (high - start) / step;
  return a < b ? [a, b] : [b, a];
}
