// The world's water tiles (core worldWater.ts), from OpenStreetMap by way of OpenFreeMap's own tiles
// of the same grid: one download each. At this zoom a shore is a few metres off at most (0.7% of the
// wet cells over Zurich and Boston differ from what sixteen z14 tiles give).
import { decodeLayers, decodeMvtGeometryRings, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { encodeWorldWater, geoToLocal, localToGeo, tileBounds, tileOf, tileRect, WATER_SIDE, WORLD_WATER_ZOOM, type GeoPoint, type TileKey, type WorldTree } from './simCore.ts';
import { isWater } from './treeClearings.ts';

/** Fills a tile's shape (rings with y down from the north, extent units a side; holes too) into wet, rows from the south. */
export function fillWater(wet: Uint8Array, side: number, rings: readonly (readonly (readonly [number, number])[])[], extent: number) {
  // Each edge on the rows it crosses, not each row over all edges: a town's houses are one shape of thousands.
  const scale = side / extent, rows: number[][] = [];
  for (const ring of rings) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [x0, y0] = ring[b], [x1, y1] = ring[a], last = Math.min(side - 1, Math.ceil(Math.max(y0, y1) * scale));
    for (let j = Math.max(0, Math.floor(Math.min(y0, y1) * scale) - 1); j <= last; j++) {
      const y = (j + 0.5) / scale;
      if ((y0 > y) !== (y1 > y)) (rows[j] ??= []).push((x0 + (y - y0) * (x1 - x0) / (y1 - y0)) * scale);
    }
  }
  rows.forEach((crossings, j) => {
    const row = (side - 1 - j) * side;
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      wet.fill(1, row + Math.min(side, Math.max(0, Math.ceil(crossings[k] - 0.5))), row + Math.max(0, Math.min(side, Math.ceil(crossings[k + 1] - 0.5))));
    }
  });
}

/** A tile's water; none where the map has no tile. */
export async function bakeWaterTile(tile: TileKey): Promise<Uint8Array | undefined> {
  const wet = await wetCells(tile);
  return wet && encodeWorldWater(wet);
}

async function wetCells(tile: TileKey): Promise<Uint8Array | undefined> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return undefined;
  const wet = new Uint8Array(WATER_SIDE ** 2), layer = decodeLayers(pbf, ['water']).get('water');
  for (const f of layer?.features ?? []) {
    if (!isWater(f)) continue;
    fillWater(wet, WATER_SIDE, decodeMvtGeometryRings(f.geom), layer!.extent);
  }
  return wet;
}

/** Outlines come from this zoom, whose points lie half a metre apart. */
const OUTLINE_ZOOM = 14;
/** Water narrower than this on average has no outline, m: about a pixel of the picture it is drawn with (the game's worldWater.ts). */
const NARROWEST = 8;

/** A ring cut to a rectangle: what is outside lies along its sides. */
function cut(ring: [number, number][], [x0, z0, x1, z1]: readonly number[]): [number, number][] {
  for (const [axis, limit, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]] as const) {
    const inside = (p: [number, number]) => (p[axis] - limit) * sign >= 0, out: [number, number][] = [];
    ring.forEach((b, i) => {
      const a = ring.at(i - 1)!;
      if (inside(a) !== inside(b)) {
        const t = (limit - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
      if (inside(b)) out.push(b);
    });
    ring = out;
  }
  return ring;
}

/** OpenStreetMap's water within reach of a place (square measure) as WaterGrid's outlines, m, to 0.1. */
export async function waterOutlines(origin: GeoPoint, reach: number, fetchTile = fetchCachedOpenFreeMapPbf): Promise<number[][]> {
  const [a, b] = [tileOf(...localToGeo(origin, -reach, reach), OUTLINE_ZOOM), tileOf(...localToGeo(origin, reach, -reach), OUTLINE_ZOOM)];
  const outlines: number[][] = [];
  for (let y = a.y; y <= b.y; y++) for (let x = a.x; x <= b.x; x++) {
    const tile = { z: OUTLINE_ZOOM, x, y }, pbf = await fetchTile(tile);
    if (!pbf) throw new Error(`OpenFreeMap has no tile ${OUTLINE_ZOOM}/${x}/${y}`);
    const layer = decodeLayers(pbf, ['water']).get('water');
    if (!layer) continue;
    // Tiles overlap a little: each gives what is in its own square.
    const r = tileRect(origin, tile), box = [Math.max(r.x0, -reach), Math.max(r.z0, -reach), Math.min(r.x1, reach), Math.min(r.z1, reach)];
    const n = 2 ** OUTLINE_ZOOM;
    for (const f of layer.features) {
      if (!isWater(f)) continue;
      const rings = decodeMvtGeometryRings(f.geom).map((ring) => ring.map(([u, v]): [number, number] =>
        geoToLocal(origin, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + v / layer.extent) / n))) * 180 / Math.PI, (x + u / layer.extent) / n * 360 - 180) as [number, number]));
      for (const ring of rings) {
        let area = 0, round = 0;
        ring.forEach(([px, pz], i) => { const [qx, qz] = ring.at(i - 1)!; area += (qx * pz - px * qz) / 2; round += Math.hypot(px - qx, pz - qz); });
        if (2 * Math.abs(area) < NARROWEST * round) continue;
        const inside = cut(ring, box);
        if (inside.length > 2) outlines.push(inside.flat().map((v) => Math.round(v * 10) / 10));
      }
    }
  }
  return outlines;
}

/** How far a tree's foot stays from the water that is drawn, m. */
export const SHORE = 3;
/** Whether water is at a place or within SHORE of it. */
export const nearWater = (wet: (x: number, z: number) => boolean, x: number, z: number) =>
  wet(x, z) || wet(x - SHORE, z) || wet(x + SHORE, z) || wet(x, z - SHORE) || wet(x, z + SHORE);

/** The last few water tiles read: the trees' tiles come sixteen to one of these. */
const read = new Map<string, Promise<Uint8Array | undefined>>();
const KEEP = 4;

function keptCells(tile: TileKey): Promise<Uint8Array | undefined> {
  const key = `${tile.x}/${tile.y}`;
  let cells = read.get(key);
  if (!cells) {
    if (read.size >= KEEP) read.delete(read.keys().next().value!);
    read.set(key, cells = wetCells(tile));
    cells.catch(() => read.delete(key)); // asked again next time
  }
  return cells;
}

/** The water that is drawn over a square of a place, from these tiles (x, z in the frame of origin, m). */
export async function wetOver(origin: GeoPoint, { x, z, half }: { x: number; z: number; half: number }): Promise<(x: number, z: number) => boolean> {
  const [a, b] = [tileOf(...localToGeo(origin, x - half, z + half), WORLD_WATER_ZOOM), tileOf(...localToGeo(origin, x + half, z - half), WORLD_WATER_ZOOM)];
  const all: (ReturnType<typeof tileRect> & { wet: Uint8Array })[] = [];
  for (let ty = a.y; ty <= b.y; ty++) for (let tx = a.x; tx <= b.x; tx++) {
    const tile = { z: WORLD_WATER_ZOOM, x: tx, y: ty }, wet = await keptCells(tile);
    if (wet) all.push({ ...tileRect(origin, tile), wet });
  }
  return (px, pz) => all.some(({ x0, z0, x1, z1, wet }) => px >= x0 && px < x1 && pz >= z0 && pz < z1
    && wet[Math.floor((pz - z0) / (z1 - z0) * WATER_SIDE) * WATER_SIDE + Math.floor((px - x0) / (x1 - x0) * WATER_SIDE)] === 1);
}

/** A tile's trees without those in the water as it is drawn: its cells are coarser than the shapes they come from. */
export async function treesOffWater(tile: TileKey, trees: WorldTree[]): Promise<WorldTree[]> {
  if (!trees.length) return trees;
  const n = 2 ** (tile.z - WORLD_WATER_ZOOM), parent = { z: WORLD_WATER_ZOOM, x: Math.floor(tile.x / n), y: Math.floor(tile.y / n) };
  const wet = await keptCells(parent);
  if (!wet) return trees;
  const { south, north, west, east } = tileBounds(parent), cell = (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180) / WATER_SIDE;
  // In metres from the parent's south-west corner; tiles count from the north.
  const side = cell * WATER_SIDE / n, x0 = (tile.x - parent.x * n) * side, z0 = (n - 1 - (tile.y - parent.y * n)) * side;
  const at = (x: number, z: number) => {
    const i = Math.floor(x / cell), j = Math.floor(z / cell);
    return i >= 0 && j >= 0 && i < WATER_SIDE && j < WATER_SIDE && wet[j * WATER_SIDE + i] === 1;
  };
  return trees.filter((t) => !nearWater(at, x0 + t.u * side, z0 + t.v * side));
}
