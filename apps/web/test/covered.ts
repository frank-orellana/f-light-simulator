// How much of what a map says is paved has no triangle over it: measured from its lines and outlines, not from the
// shapes made of them, as those may be what is wrong. For the tests here, and to run over real maps in the game's page.

type Place = readonly [number, number];
/** x and z of three corners. */
export type Triangle = readonly [number, number, number, number, number, number];
const CELL = 20, EDGE = 0.02;

/** The m2 (one spot each, some of them) of spots under none of the triangles. */
export function uncovered(spots: Iterable<readonly [x: number, z: number, m2: number]>, triangles: readonly Triangle[]) {
  const cells = new Map<string, Triangle[]>();
  for (const t of triangles) {
    const i1 = Math.floor(Math.max(t[0], t[2], t[4]) / CELL), j1 = Math.floor(Math.max(t[1], t[3], t[5]) / CELL);
    for (let i = Math.floor(Math.min(t[0], t[2], t[4]) / CELL); i <= i1; i++) for (let j = Math.floor(Math.min(t[1], t[3], t[5]) / CELL); j <= j1; j++) {
      const key = `${i},${j}`, cell = cells.get(key);
      if (cell) cell.push(t); else cells.set(key, [t]);
    }
  }
  const isIn = (x: number, z: number, [ax, az, bx, bz, cx, cz]: Triangle) => {
    const side = (px: number, pz: number, qx: number, qz: number) => ((qx - px) * (z - pz) - (qz - pz) * (x - px)) / (Math.hypot(qx - px, qz - pz) || 1);
    const a = side(ax, az, bx, bz), b = side(bx, bz, cx, cz), c = side(cx, cz, ax, az);
    return Math.min(a, b, c) >= -EDGE || Math.max(a, b, c) <= EDGE;
  };
  let all = 0, missing = 0;
  const where: [number, number][] = [];
  for (const [x, z, m2] of spots) {
    all += m2;
    if (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)?.some((t) => isIn(x, z, t))) continue;
    missing += m2;
    where.push([x, z]);
  }
  return { all, missing, where };
}

/** Spots all over a line's paving, half metres to each side of each of its pieces, about one a step. */
export function* alongLine(points: readonly Place[], half: number, step = 1): Generator<[number, number, number]> {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, length = Math.hypot(dx, dz);
    if (length < 0.25) continue;
    const n = Math.ceil(length / step), m = Math.ceil(2 * half / step), m2 = length * 2 * half / (n * m);
    for (let k = 0; k < n; k++) for (let o = 0; o < m; o++) {
      const u = (k + 0.5) / n, v = ((o + 0.5) / m * 2 - 1) * half / length;
      yield [ax + dx * u + dz * v, az + dz * u - dx * v, m2];
    }
  }
}

/** Spots all over the inside of an outline, one a step each way. */
export function* insideRing(ring: readonly Place[], step = 1): Generator<[number, number, number]> {
  const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
  for (let z = Math.min(...zs) + step / 2; z < Math.max(...zs); z += step) for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[j];
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
    }
    if (inside) yield [x, z, step * step];
  }
}
