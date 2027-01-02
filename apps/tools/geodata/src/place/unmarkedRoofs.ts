// Finds the roofs in a laser scan that does not mark its buildings (most of the American ones: San
// Francisco, Seattle, New York...), from its points alone: no map of outlines is needed, so none's licence
// comes with it. A roof stops the light, where a tree's leaves let some through; it is smooth; it is wider
// than a parked plane's body; and it has an edge to step down from, where a hill does not.

export interface LooseScan {
  /** Cells east and north; cell: their side, m. */
  width: number; height: number; cell: number;
  /** The highest last return of what is not ground in each cell, m from the sea; NaN: none. */
  top: Float32Array;
  /** How many points of each cell are not ground, and how many of those let light through to something below. */
  above: Uint8Array; through: Uint8Array;
  /** The ground's heights in each cell added up, and how many they are. */
  sum: Float32Array; hits: Uint16Array;
}

export const RULES = {
  /** What is lower than this over the ground is no building, m. */
  low: 2.4,
  /** The share of the light that may pass through, round a cell. */
  through: 0.35,
  /** The share of the points round a cell that may be the ground. */
  ground: 0.35,
  /** How rough the smoothest 2.5 m square with the cell in it may be, m. */
  rough: 0.3,
  /** What is higher than this over the ground is no tree, however rough it is and whatever light it lets through: a tower's machines, a spire, a crown of glass, m. */
  tree: 50,
  /** Narrower than twice this is nothing, m: masts, fences, wires. */
  narrow: 1.25,
  /** A building's middle is wider than twice this, m, and is this share of it. A plane is mostly body, wings and tail round a small middle. */
  wide: 3.5, share: 0.45,
  /**
   * What is higher than `plane` over the ground is no plane. There machinery may cut a roof into narrow pieces: one is a building's if this share
   * of it is as even as only what is built is (`even`, as `rough`, m). A tree's crown has hardly any of that, however close it is.
   */
  plane: 12, flat: 0.15, even: 0.1,
  /** Nor is a piece higher than this, m, and larger than that, m², trees, though none of it is even: of a wood so high, light leaves no piece as large. */
  grove: 30, crown: 250,
  /** How far from a sure roof its edges and what stands on it are still taken, m. */
  reach: 2,
  /** A narrow arm larger than this, m², that leads to no other wide middle is a passenger bridge with its plane: what is further than `bridge` m along it goes. */
  arm: 200, bridge: 24,
  /** A rough patch with this share of its edge on a roof as high is part of the roof. */
  ring: 0.5,
  /** The same for one higher than `plane` that lets through no more than `shade` of the light: a roof's end full of machines has the street on its other sides. Cypresses let through 0.27 and more. */
  side: 0.15, shade: 0.25,
  /** The smallest that is taken, m². */
  least: 40,
};

const SIDE = 4;
/** The ground's height at each 4 m square, under the buildings too: from what is round them. */
export function groundUnder({ width: W, height: H, cell, sum, hits }: Pick<LooseScan, 'width' | 'height' | 'cell' | 'sum' | 'hits'>): (o: number) => number {
  const k = Math.round(SIDE / cell);
  let w = Math.ceil(W / k), h = Math.ceil(H / k), v = new Float32Array(w * h), n = new Float32Array(w * h);
  for (let j = 0, o = 0; j < H; j++) for (let i = 0; i < W; i++, o++) if (hits[o]) { const q = Math.floor(j / k) * w + Math.floor(i / k); v[q] += sum[o]; n[q] += hits[o]; }
  for (let q = 0; q < v.length; q++) if (n[q]) { v[q] /= n[q]; n[q] = 1; }
  // Halved until there is one square, then what is empty is filled from the next coarser, smoothly.
  const levels = [{ w, h, v, n }];
  while (w > 1 || h > 1) {
    const a = levels[levels.length - 1];
    w = Math.ceil(w / 2); h = Math.ceil(h / 2); v = new Float32Array(w * h); n = new Float32Array(w * h);
    for (let j = 0; j < a.h; j++) for (let i = 0; i < a.w; i++) { const p = j * a.w + i, q = (j >> 1) * w + (i >> 1); v[q] += a.v[p] * a.n[p]; n[q] += a.n[p]; }
    for (let q = 0; q < v.length; q++) if (n[q]) { v[q] /= n[q]; n[q] = 1; }
    levels.push({ w, h, v, n });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const a = levels[l], b = levels[l + 1];
    for (let j = 0; j < a.h; j++) for (let i = 0; i < a.w; i++) {
      if (a.n[j * a.w + i]) continue;
      const x = Math.max(0, Math.min(b.w - 1, i / 2 - 0.25)), y = Math.max(0, Math.min(b.h - 1, j / 2 - 0.25)), i0 = Math.floor(x), j0 = Math.floor(y), i1 = Math.min(b.w - 1, i0 + 1), j1 = Math.min(b.h - 1, j0 + 1);
      const u = x - i0, t = y - j0, at = (p: number, q: number) => b.v[q * b.w + p];
      a.v[j * a.w + i] = (at(i0, j0) * (1 - u) + at(i1, j0) * u) * (1 - t) + (at(i0, j1) * (1 - u) + at(i1, j1) * u) * t;
    }
  }
  const fine = levels[0];
  return (o) => fine.v[Math.floor(Math.floor(o / W) / k) * fine.w + Math.floor(o % W / k)];
}

/** Each cell's sum over the square of (2 r + 1) cells round it. */
function boxSum(from: ArrayLike<number>, W: number, H: number, r: number): Float32Array {
  const line = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let j = 0; j < H; j++) { let s = 0; for (let i = -r; i < W; i++) { if (i + r < W) s += from[j * W + i + r]; if (i - r - 1 >= 0) s -= from[j * W + i - r - 1]; if (i >= 0) line[j * W + i] = s; } }
  const col = new Float64Array(W);
  for (let j = -r; j < H; j++) {
    if (j + r < H) for (let i = 0; i < W; i++) col[i] += line[(j + r) * W + i];
    if (j - r - 1 >= 0) for (let i = 0; i < W; i++) col[i] -= line[(j - r - 1) * W + i];
    if (j >= 0) for (let i = 0; i < W; i++) out[j * W + i] = col[i];
  }
  return out;
}
/** The square of how far each cell is from the nearest one that is `to` (in cells), no further than `far`. */
export function within(is: Uint8Array, to: 0 | 1, W: number, H: number, far: number): Uint8Array {
  // Whether there is one within `far`: along the rows first, then round by the columns.
  const along = new Uint16Array(W * H).fill(65535), out = new Uint8Array(W * H), r = Math.floor(far);
  for (let j = 0; j < H; j++) {
    let d = 65535;
    for (let i = 0; i < W; i++) { d = is[j * W + i] === to ? 0 : Math.min(65535, d + 1); along[j * W + i] = d; }
    d = 65535;
    for (let i = W - 1; i >= 0; i--) { d = is[j * W + i] === to ? 0 : Math.min(65535, d + 1); if (d < along[j * W + i]) along[j * W + i] = d; }
  }
  const half = Array.from({ length: r + 1 }, (_, b) => Math.sqrt(far * far - b * b));
  for (let b = -r; b <= r; b++) { const reach = half[Math.abs(b)]; for (let j = Math.max(0, -b); j < Math.min(H, H - b); j++) for (let i = 0, o = j * W, q = o + b * W; i < W; i++, o++, q++) if (along[q] <= reach) out[o] = 1; }
  return out;
}

/** The roofs: `top` where there is one, NaN elsewhere. late: gets what only the rules for what is higher than `plane` let in (`flat`, `grove`, `side`). */
export function findRoofs(scan: LooseScan, rules = RULES, late = new Uint8Array(scan.top.length)): Float32Array {
  const { width: W, height: H, cell, top, above, through, hits } = scan, N = W * H, ground = groundUnder(scan);
  const high = new Uint8Array(N);
  for (let o = 0; o < N; o++) if (top[o] - ground(o) > rules.low) high[o] = 1;
  const all = boxSum(above, W, H, 1), passed = boxSum(through, W, H, 1), floor = boxSum(hits, W, H, 1);

  // How far each 5 x 5 cells' tops are from a plane, m.
  const rough = new Float32Array(N).fill(Infinity), R = 2;
  for (let j = R; j < H - R; j++) for (let i = R; i < W - R; i++) {
    const o = j * W + i;
    if (!high[o]) continue;
    let n = 0, sx = 0, sy = 0, sz = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0, zz = 0;
    const base = top[o];
    for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
      const q = o + b * W + a;
      if (!high[q]) continue;
      const z = top[q] - base;
      n++; sx += a; sy += b; sz += z; xx += a * a; xy += a * b; yy += b * b; xz += a * z; yz += b * z; zz += z * z;
    }
    if (n < 6) continue; // where the scan is thin, a cell in two is empty
    xx -= sx * sx / n; xy -= sx * sy / n; yy -= sy * sy / n; xz -= sx * sz / n; yz -= sy * sz / n; zz -= sz * sz / n;
    const det = xx * yy - xy * xy;
    if (det <= 0) continue;
    const p = (xz * yy - yz * xy) / det, q = (yz * xx - xz * xy) / det;
    rough[o] = Math.sqrt(Math.max(0, zz - p * xz - q * yz) / n);
  }
  const sure = new Uint8Array(N);
  for (let j = R; j < H - R; j++) for (let i = R; i < W - R; i++) {
    const o = j * W + i;
    if (top[o] - ground(o) > rules.tree) { sure[o] = 1; continue; }
    if (!high[o] || passed[o] > rules.through * all[o] || floor[o] > rules.ground * (floor[o] + all[o])) continue;
    search: for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (rough[o + b * W + a] < rules.rough) { sure[o] = 1; break search; }
  }
  // Small gaps are closed (what stands on a roof, cells without a point), then what is narrow goes, then the edges come back.
  const shut = 1.5 / cell, empty = (o: number) => !above[o] && !hits[o];
  const closed = within(within(sure, 1, W, H, shut), 0, W, H, shut).map((v, o) => (sure[o] || (!v && (high[o] || empty(o))) ? 1 : 0));
  const opened = (r: number) => { const core = within(closed, 0, W, H, r).map((v) => 1 - v); return within(core, 1, W, H, r).map((v, o) => v & closed[o]); };
  const roof = opened(rules.narrow / cell), round = within(roof, 1, W, H, rules.reach / cell);
  // An edge's cell comes back if little light passes it; one all in the leaves does not.
  for (let o = 0; o < N; o++) roof[o] = roof[o] || (round[o] && high[o] && (sure[o] || (passed[o] <= 0.5 * all[o] && through[o] <= 0.5 * above[o]))) ? 1 : 0;

  // Each wide middle, and what is nearest to it along the roofs.
  const middle = opened(rules.wide / cell), of = new Int32Array(N), wide = [0], size = [0], order: number[] = [];
  const beside = (o: number) => { const i = o % W; return [i ? o - 1 : -1, i < W - 1 ? o + 1 : -1, o - W, o + W < N ? o + W : -1]; };
  for (let first = 0; first < N; first++) {
    if (of[first] || !middle[first]) continue;
    const id = wide.length, from = order.length;
    of[first] = id;
    order.push(first);
    for (let n = from; n < order.length; n++) for (const q of beside(order[n])) if (q >= 0 && middle[q] && !of[q]) { of[q] = id; order.push(q); }
    wide.push(order.length - from);
    size.push(order.length - from);
  }
  const far = new Uint16Array(N);
  for (let n = 0; n < order.length; n++) for (const q of beside(order[n])) if (q >= 0 && roof[q] && !of[q]) { of[q] = of[order[n]]; far[q] = Math.min(65534, far[order[n]] + 1); size[of[q]]++; order.push(q); }

  // Planes at their gates.
  const near = within(middle, 1, W, H, 2 / cell), seen = new Uint8Array(N), most = rules.arm / cell ** 2, reach = rules.bridge / cell, cut = new Uint8Array(N);
  for (const first of order) {
    if (seen[first] || near[first]) continue;
    const arm = [first];
    let alone = true;
    seen[first] = 1;
    for (let n = 0; n < arm.length; n++) for (const q of beside(arm[n])) if (q >= 0 && of[q]) { if (of[q] !== of[first]) alone = false; else if (!near[q] && !seen[q]) { seen[q] = 1; arm.push(q); } }
    if (alone && arm.length > most) for (const o of arm) if (far[o] > reach) { cut[o] = 1; size[of[o]]--; }
  }

  const out = new Float32Array(N).fill(NaN), least = rules.least / cell ** 2, even = new Uint32Array(wide.length), tall = new Float64Array(wide.length);
  for (const o of order) if (!cut[o] && high[o]) { if (rough[o] < rules.even) even[of[o]]++; tall[of[o]] += top[o] - ground(o); }
  const plain = (k: number) => wide[k] >= rules.share * size[k];
  const built = size.map((n, k) => n >= least && (plain(k) || (tall[k] > rules.plane * n && even[k] >= rules.flat * n) || (tall[k] > rules.grove * n && n * cell ** 2 >= rules.crown)));
  for (const o of order) if (!cut[o] && built[of[o]]) { out[o] = top[o]; if (!plain(of[o])) late[o] = 1; }

  // Machines on a roof are rough and let light through: what is as high as the roof round it is part of it. A courtyard's tree is not.
  const RISE = 3, quarter = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 2];
  const fill = (may: (o: number) => unknown, ring: number, most: number, always = false) => {
    const looked = new Uint8Array(N);
    for (const start of order) if (out[start] === out[start]) for (const first of beside(start)) {
      if (first < 0 || looked[first] || !may(first) || out[first] === out[first]) continue;
      const patch = [first], rim: number[] = [], tops: number[] = [];
      let open = 0, points = 0, light = 0, lates = 0;
      looked[first] = 1;
      for (let n = 0; n < patch.length; n++) {
        tops.push(top[patch[n]]); points += above[patch[n]]; light += through[patch[n]];
        for (const q of beside(patch[n])) if (q >= 0) { if (out[q] === out[q]) { rim.push(out[q]); lates += late[q]; } else if (!may(q)) open++; else if (!looked[q]) { looked[q] = 1; patch.push(q); } }
      }
      if (rim.length > ring * (rim.length + open) && light <= most * points && quarter(tops) > quarter(rim) - RISE) for (const o of patch) { out[o] = top[o]; if (always || lates > rim.length / 2) late[o] = 1; }
    }
  };
  fill((o) => high[o], rules.ring, 1);
  fill((o) => high[o] && top[o] - ground(o) > rules.plane, rules.side, rules.shade, true);
  return out;
}
