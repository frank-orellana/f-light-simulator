// The world's tiles of piers and docks (core worldPiers.ts), from OpenStreetMap by way of OpenFreeMap's tiles: its
// piers' outlines as a few boxes (footprints.ts), and those it has as a line as a narrow deck along it.
import { boxes, type Box, type Point } from './footprints.ts';
import { decodeMvtGeometryRings, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { clipLine, encodeWorldPiers, tileBounds, type PierKind, type TileKey, type WorldPier } from './simCore.ts';
import { decodeLayers, isWater } from './treeClearings.ts';
import { fillWater } from './waterTiles.ts';

/** How wide a deck is that the map has as a line, m: a jetty between boats, and one that bicycles or a paving say more of. */
const NARROW = 2.4, WIDE = 4;
/** From this width on it is a pier on piles, not a dock that floats, m. */
const PIER = 5;
/** Smaller ones are left out: steps, a buoy's mooring, what a tile's edge cuts off, m². */
const LEAST = 6;
/** Pixels of a tile (about 2 m), to tell whether a deck is over water at all. */
const SIDE = 1024;

export interface PierShapes {
  /** Outlines and lines in metres east and north of the tile's south-west corner. */
  areas: Point[][];
  lines: { line: Point[]; wide: boolean }[];
}

/** The part of an outline inside a square of this side: tiles overlap, and each has only its own. */
export function clipArea(ring: readonly Point[], side: number): Point[] {
  let out = [...ring];
  for (const [k, edge, keep] of [[0, 0, 1], [0, side, -1], [1, 0, 1], [1, side, -1]] as const) {
    const from = out, inside = (p: Point) => (p[k] - edge) * keep >= 0;
    out = [];
    from.forEach((b, i) => {
      const a = from[(i + from.length - 1) % from.length];
      if (inside(a) !== inside(b)) {
        const t = (edge - a[k]) / (b[k] - a[k]);
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
      if (inside(b)) out.push(b);
    });
  }
  return out;
}

/** The decks of these shapes; side: the tile's, m; isWet: whether there is water at a place. */
export function piersOf({ areas, lines }: PierShapes, side: number, isWet: (x: number, z: number) => boolean): WorldPier[] {
  const out: WorldPier[] = [];
  const add = (b: Box, kind: PierKind) => {
    const sin = Math.sin(b.heading), cos = Math.cos(b.heading);
    if (b.width * b.length < LEAST) return;
    // A boardwalk on land lies on the ground, as the photo has it.
    const wet = [-0.45, -0.15, 0.15, 0.45].some((along) => [-0.5, 0.5].some((across) =>
      isWet(b.x + along * b.length * sin + across * (b.width + 4) * cos, b.z + along * b.length * cos - across * (b.width + 4) * sin)));
    if (wet) out.push({ u: b.x / side, v: b.z / side, width: b.width, length: b.length, heading: b.heading, kind });
  };
  for (const area of areas) {
    const ring = clipArea(area, side);
    if (ring.length < 3) continue;
    const parts = boxes(ring);
    // One pier is one height, whatever its parts.
    const kind = Math.max(...parts.map((b) => b.width)) >= PIER ? 'pier' : 'dock';
    for (const b of parts) add(b, kind);
  }
  for (const { line, wide } of lines) {
    const width = wide ? WIDE : NARROW;
    for (const part of clipLine(line, { x0: 0, z0: 0, x1: side, z1: side })) for (let i = 1; i < part.length; i++) {
      const [ax, az] = part[i - 1], [bx, bz] = part[i], long = Math.hypot(bx - ax, bz - az);
      // On past a bend by half its width: no notch in its outer side.
      const more = (i > 1 ? width / 2 : 0) + (i < part.length - 1 ? width / 2 : 0), shift = ((i < part.length - 1 ? width / 2 : 0) - (i > 1 ? width / 2 : 0)) / 2;
      if (long < 0.5) continue;
      const dx = (bx - ax) / long, dz = (bz - az) / long;
      add({ x: (ax + bx) / 2 + dx * shift, z: (az + bz) / 2 + dz * shift, width, length: long + more, heading: Math.atan2(dx, dz) }, wide ? 'pier' : 'dock');
    }
  }
  return out;
}

/** A tile's piers and docks; an empty file where it has none. */
export async function bakePierTile(tile: TileKey): Promise<Uint8Array> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return encodeWorldPiers([]);
  const layers = decodeLayers(pbf, ['transportation', 'water']), roads = layers.get('transportation');
  const piers = roads?.features.filter((f) => f.tags.get('class') === 'pier') ?? [];
  if (!roads || !piers.length) return encodeWorldPiers([]);
  const { west, east, south, north } = tileBounds(tile), side = (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180), scale = side / roads.extent;
  const shape = (geom: number[]) => decodeMvtGeometryRings(geom).map((ring) => ring.map(([x, y]): Point => [x * scale, side - y * scale]));
  const wet = new Uint8Array(SIDE ** 2), water = layers.get('water');
  for (const f of water?.features ?? []) if (isWater(f)) fillWater(wet, SIDE, decodeMvtGeometryRings(f.geom), water!.extent);
  const cell = (v: number) => Math.max(0, Math.min(SIDE - 1, Math.floor(v / side * SIDE)));
  return encodeWorldPiers(piersOf({
    // A hole in a pier is a pool of water in it; too small to matter to who flies over it.
    areas: piers.filter((f) => f.type === 3).flatMap((f) => shape(f.geom).filter(isOuter)),
    lines: piers.filter((f) => f.type === 2).flatMap((f) => shape(f.geom).map((line) => ({ line, wide: f.tags.get('bicycle') === 'yes' || f.tags.get('surface') === 'paved' }))),
  }, side, (x, z) => wet[cell(z) * SIDE + cell(x)] === 1));
}

/** The tiles' outlines go one way round and their holes the other: clockwise seen from above, with north up. */
const isOuter = (ring: readonly Point[]) => ring.reduce((sum, [x, z], i) => { const [a, b] = ring[(i + 1) % ring.length]; return sum + x * b - a * z; }, 0) < 0;
