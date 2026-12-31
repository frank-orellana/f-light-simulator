// A line as a flat ribbon, for taxiways and their lines. No Babylon here: tested by itself (test/ribbon.test.ts).

/** x and z. */
export type Place = readonly [number, number];
/** A cut across a ribbon: its left and right edge there. */
export interface Cut { left: Place; right: Place }
/** A piece between two cuts. */
export interface Stretch { from: Cut; to: Cut }

/** At a bend the edges reach out no farther than this many half widths. */
const MITRE = 2;

/**
 * The pieces of a line's ribbon, half metres to each side, along it: no point is where the one before is. At a bend two of them
 * share a cut halfway between their ways. Where that would reach out too far, or farther back than half a piece, both
 * end square and lie over each other on the inside, with a wedge between them on the outside: with the cut moved
 * instead, the whole of a long piece would grow narrow towards it, or fold over.
 */
export function ribbonOf(points: readonly Place[], half: number): Stretch[] {
  const out: Stretch[] = [], count = points.length - 1;
  if (count < 1) return out;
  const cut = ([x, z]: Place, nx: number, nz: number): Cut => ({ left: [x - nx, z - nz], right: [x + nx, z + nz] });
  /** To the right of piece i, half long. */
  const ways = Array.from({ length: count }, (_, i) => {
    const dx = points[i + 1][0] - points[i][0], dz = points[i + 1][1] - points[i][1], length = Math.hypot(dx, dz);
    return { nx: dz / length * half, nz: -dx / length * half, length };
  });
  let from = cut(points[0], ways[0].nx, ways[0].nz);
  for (let i = 0; i < count; i++) {
    const a = ways[i], b = ways[i + 1], end = points[i + 1];
    if (!b) {
      out.push({ from, to: cut(end, a.nx, a.nz) });
      break;
    }
    const mx = (a.nx + b.nx) / 2, mz = (a.nz + b.nz) / 2, middle = Math.hypot(mx, mz) / half; // the cosine of half the bend
    const reach = 1 / (middle * middle), isShort = middle * MITRE >= 1;
    if (isShort && half * Math.sqrt(1 - Math.min(1, middle * middle)) / middle <= Math.min(a.length, b.length) / 2) {
      const shared = cut(end, mx * reach, mz * reach);
      out.push({ from, to: shared });
      from = shared;
      continue;
    }
    out.push({ from, to: cut(end, a.nx, a.nz) });
    from = cut(end, b.nx, b.nz);
    if (middle < 1e-3) continue; // straight back
    // On the left where it bends to the right.
    const side = a.nz * b.nx - a.nx * b.nz > 0 ? -1 : 1, [x, z] = end, far = side * (isShort ? reach : 1 / middle);
    out.push({
      from: { left: end, right: [x + side * a.nx, z + side * a.nz] },
      to: { left: [x + side * b.nx, z + side * b.nz], right: [x + far * mx, z + far * mz] },
    });
  }
  return out;
}
