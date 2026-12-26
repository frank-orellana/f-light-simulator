// Roads through hills. The ground is one height a place, so a tunnel is an exception to it: the space over
// its road is air, up to its vault, whatever the ground's height there. The ground's triangles are cut where
// they cross that space (cutGround, for the renderer), and what flies there meets the road, the walls and the
// vault (hollowAt, for world.ts). A tunnel is some numbers in TUNNELS, true to a laser scan; nothing else knows them.
import { geoToLocal, type GeoPoint, type Structure } from './map.ts';

export interface Tunnel {
  name: string;
  /** Its two mouths: latitude, longitude, and the road's height above the sea, m. */
  mouths: readonly [readonly [number, number, number], readonly [number, number, number]];
  /** Between its walls, m. */
  width: number;
  /** Over the road, m: how high the walls stand before the vault begins, and its middle. */
  walls: number; crown: number;
  /** How far before each mouth the road goes on, in a cutting where the ground is higher, and how much higher it is there than at the mouth, m. */
  cutting: readonly [number, number]; rise: readonly [number, number];
  /** Lanes painted on the road. */
  lanes: number;
}

export const TUNNELS: readonly Tunnel[] = [
  // The upper deck's road and half of the bore (164 m, 20 m wide and 16 high inside); the lower deck, under it, is not made.
  // Mouths, road and cuttings from the USGS laser scan of 2023.
  { name: 'Yerba Buena Tunnel', mouths: [[37.808991, -122.366279, 52.3], [37.810165, -122.365038, 56]], width: 20, walls: 4.5, crown: 9.8, cutting: [78, 61], rise: [1, 2], lanes: 5 },
];

/** A tunnel in a map's frame: its first mouth, the level way in from there, and the road's height and rise. */
export interface Bore { tunnel: Tunnel; x: number; z: number; ux: number; uz: number; length: number; y: number; slope: number }

/** How thick its walls are, and the ground that is cut out over its vault, m. */
export const LINING = 1;
/** Within this of the map's origin, m. */
const REACH = 200_000;

export function boresOf(origin: GeoPoint, tunnels = TUNNELS): Bore[] {
  return tunnels.flatMap((tunnel) => {
    const [[aLat, aLon, a], [bLat, bLon, b]] = tunnel.mouths, [x, z] = geoToLocal(origin, aLat, aLon), [ex, ez] = geoToLocal(origin, bLat, bLon);
    if (Math.hypot(x, z) > REACH) return [];
    const length = Math.hypot(ex - x, ez - z);
    return [{ tunnel, x, z, ux: (ex - x) / length, uz: (ez - z) / length, length, y: a - origin.elevation, slope: (b - a) / length }];
  });
}

/** The road's height this far in. */
export function roadAt({ y, slope, length, tunnel: { cutting, rise } }: Bore, along: number): number {
  if (along < 0) return y - rise[0] * along / cutting[0];
  return along > length ? y + slope * length + rise[1] * (along - length) / cutting[1] : y + slope * along;
}
/** The vault's height over the road, this far from the middle; 0 past the walls. */
export function vaultAt({ tunnel: { width, walls, crown } }: Bore, across: number): number {
  const t = across / (width / 2);
  return Math.abs(t) >= 1 ? 0 : walls + (crown - walls) * Math.sqrt(1 - t * t);
}
/** A place from the first mouth: along the road, and across it to the left. */
const alongOf = (b: Bore, x: number, z: number) => (x - b.x) * b.ux + (z - b.z) * b.uz;
const acrossOf = (b: Bore, x: number, z: number) => (z - b.z) * b.ux - (x - b.x) * b.uz;
export const placeIn = (b: Bore, along: number, across: number): [number, number] => [b.x + along * b.ux - across * b.uz, b.z + along * b.uz + across * b.ux];

/** How far a mouth's wall reaches past the road's sides, m. */
const WING = 6;
/** Whether a house or tree there would stand in a mouth's wall (the open map has its pillars as houses) or on the road before it. */
export function inMouth(bores: readonly Bore[], x: number, z: number): boolean {
  return bores.some((b) => {
    const along = alongOf(b, x, z), aside = Math.abs(acrossOf(b, x, z)) - b.tunnel.width / 2, before = along < b.length / 2 ? -along : along - b.length;
    return (Math.abs(before) < 8 && aside < LINING + WING + 4) || (before > 0 && before < b.tunnel.cutting[along < 0 ? 0 : 1] && aside < LINING + 3);
  });
}

/** Where a point is in a hollow: the road under it, and the way out of the wall or vault it is in, if it is (depth 0: it is not). */
export interface Hollow { road: number; depth: number; normal: [number, number, number] }
export const hollow = (): Hollow => ({ road: 0, depth: 0, normal: [0, 1, 0] });
/** How far into a wall or the vault a point may be and still be pushed back, m: deeper it is in the hill. */
const INTO = 2;

/**
 * Whether a point is in a tunnel or its cuttings, where the ground is as high as `ground` there; into `out`,
 * what is there in its place. y: the point's height; of a place looked down on from above, Infinity.
 */
export function hollowAt(bores: readonly Bore[], x: number, y: number, z: number, ground: number, out: Hollow): boolean {
  for (const b of bores) {
    const along = alongOf(b, x, z), { width, crown, cutting } = b.tunnel, half = width / 2;
    if (along < -cutting[0] || along > b.length + cutting[1]) continue;
    const across = acrossOf(b, x, z), aside = Math.abs(across) - half;
    if (aside > INTO) continue;
    const road = roadAt(b, along);
    if (ground < road && y > road - 1) { // the road is over it
      if (aside > 0) continue;
      out.road = road;
      out.depth = 0;
      return true;
    }
    if (along < 0 || along > b.length) {
      const roof = road + crown + LINING;
      if (aside > 0 || (ground > roof && y > roof)) continue; // over the cut, what is left of the hill
      out.road = road;
      out.depth = 0;
      return true;
    }
    const over = y - road;
    if (over > crown + INTO || y > ground) continue;
    out.road = road;
    out.depth = 0;
    const vault = vaultAt(b, across);
    if (aside > 0) { // in a wall
      const side = across > 0 ? -1 : 1;
      out.depth = aside;
      out.normal = [-b.uz * side, 0, b.ux * side];
    } else if (over > vault) { // in the vault: its way out leans in from the sides
      const lean = -across / half * 0.7, long = Math.hypot(1, lean);
      out.depth = (over - vault) / long;
      out.normal = [-b.uz * lean / long, -1 / long, b.ux * lean / long];
    }
    return true;
  }
  return false;
}

/** One of a mesh's kinds of data: so many numbers a corner. */
export interface Corners { data: number[]; size: number }

/**
 * A ground's triangles without what is in a tunnel's way: `kinds` are its corners' data, their places first,
 * from (x, z) in the map; cut triangles have new corners at the ends. Undefined: none of them is.
 */
export function cutGround(bores: readonly Bore[], x: number, z: number, kinds: readonly Corners[], indices: readonly number[]): number[] | undefined {
  let list: readonly number[] = indices;
  const [{ data: p }] = kinds;
  // Its first cutting, itself and the other cutting: the road is straight in each.
  for (const b of bores) for (const [start, end] of [[-b.tunnel.cutting[0], 0], [0, b.length], [b.length, b.length + b.tunnel.cutting[1]]]) {
    const { width, crown } = b.tunnel, half = width / 2 + LINING, slope = (roadAt(b, end) - roadAt(b, start)) / (end - start);
    // In the way: what is on the inner side of all six, each a, b, c, d of ax + by + cz + d > 0.
    const from = (b.x - x) * b.ux + (b.z - z) * b.uz, side = (b.z - z) * b.ux - (b.x - x) * b.uz, road = roadAt(b, start) - slope * (start + from);
    const planes = [
      [b.ux, 0, b.uz, -start - from], [-b.ux, 0, -b.uz, end + from],
      [-b.uz, 0, b.ux, half - side], [b.uz, 0, -b.ux, half + side],
      [-slope * b.ux, 1, -slope * b.uz, -road], [slope * b.ux, -1, slope * b.uz, road + crown + LINING],
    ];
    const off = (k: number, [i, j, l, m]: number[]) => p[3 * k] * i + p[3 * k + 1] * j + p[3 * k + 2] * l + m;
    /** The corner where the side from i to j crosses the plane. */
    const between = (i: number, j: number, di: number, dj: number) => {
      const t = di / (di - dj), at = p.length / 3;
      for (const { data, size } of kinds) for (let n = 0; n < size; n++) data.push(data[i * size + n] + (data[j * size + n] - data[i * size + n]) * t);
      return at;
    };
    const kept: number[] = [];
    let cut = false;
    for (let t = 0; t < list.length; t += 3) {
      const triangle = [list[t], list[t + 1], list[t + 2]];
      if (planes.some((plane) => triangle.every((k) => off(k, plane) <= 0))) { kept.push(...triangle); continue; }
      cut = true;
      let rest = triangle;
      for (const plane of planes) {
        const inner: number[] = [], outer: number[] = [];
        rest.forEach((k, n) => {
          const next = rest[(n + 1) % rest.length], d = off(k, plane), e = off(next, plane);
          if (d >= 0) inner.push(k);
          if (d <= 0) outer.push(k);
          if (d * e < 0) { const c = between(k, next, d, e); inner.push(c); outer.push(c); }
        });
        for (let n = 2; n < outer.length; n++) kept.push(outer[0], outer[n - 1], outer[n]);
        rest = inner;
        if (rest.length < 3) break;
      }
    }
    if (cut) list = kept;
  }
  return list === indices ? undefined : list as number[];
}

/** How far a mouth's wall reaches over the vault's lining, m. */
const OVER = 1.5;
/** A cutting's wall, a piece STEP long: from and to so far along, on this side (1 or -1), and the heights of its top at both ends. */
export interface CuttingWall { from: number; to: number; side: number; tops: [number, number] }
const STEP = 4;

/** What is solid of it besides the vault: the mouths' walls, and the cuttings', of which the renderer draws `cuttings`, their tops sloping. heightAt: the ground's height. */
export function tunnelWalls(b: Bore, heightAt: (x: number, z: number) => number): { mouths: Structure[]; cuttings: CuttingWall[]; solids: Structure[] } {
  const { width, crown, cutting } = b.tunnel, half = width / 2, heading = Math.atan2(b.ux, b.uz), mouths: Structure[] = [], cuttings: CuttingWall[] = [], low: Structure[] = [];
  const box = (walls: Structure[], along: number, across: number, wide: number, long: number, bottom: number, top: number) => {
    const [x, z] = placeIn(b, along, across);
    walls.push({ kind: 'building', x, z, width: wide, length: long, heading, bottom, top, surface: 'concrete' });
  };
  const ground = (along: number, across: number) => heightAt(...placeIn(b, along, across));
  for (const end of [0, 1]) {
    const mouth = end ? b.length : 0, out = end ? 1 : -1, road = roadAt(b, mouth), top = road + crown + LINING + OVER;
    // Over the vault until the ground is higher than that, and beside it as far as the ground is low.
    let hood = 1;
    while (hood < 30 && Math.min(...[-half, 0, half].map((t) => ground(mouth - out * hood, t))) < road + crown + LINING) hood++;
    box(mouths, mouth - out * hood / 2, 0, width + 2 * LINING, hood, road + crown, road + crown + LINING);
    box(mouths, mouth - out * LINING / 2, 0, width + 2 * (LINING + WING), LINING, road + crown, top);
    for (const side of [-1, 1]) {
      box(mouths, mouth - out * hood / 2, side * (half + LINING / 2), LINING, hood, road - 2, road + crown + LINING);
      box(mouths, mouth - out * LINING / 2, side * (half + LINING + WING / 2), WING, LINING, road - 2, top);
      // A little over the ground beside it, and over the road.
      const topAt = (along: number) => Math.min(top, Math.max(ground(along, side * (half + LINING + 0.5)), roadAt(b, along)) + 0.8);
      for (let d = 0; d < cutting[end]; d += STEP) {
        const from = mouth + out * d, to = mouth + out * Math.min(cutting[end], d + STEP), tops: [number, number] = [topAt(from), topAt(to)];
        cuttings.push({ from, to, side, tops });
        box(low, (from + to) / 2, side * (half + LINING / 2), LINING, Math.abs(to - from), roadAt(b, from) - 2, Math.max(...tops));
      }
    }
  }
  return { mouths, cuttings, solids: [...mouths, ...low] };
}
