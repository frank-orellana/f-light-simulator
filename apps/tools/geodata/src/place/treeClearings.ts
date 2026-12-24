// Where trees do not grow, from OpenStreetMap through OpenFreeMap's z14 vector tiles (the same
// cached tiles the world buildings come from): building footprints and road corridors. Land
// cover is 10 m pixels, so on its own it puts trees on houses and in streets.
import { fetchCachedOpenFreeMapPbf, PbReader, decodeMvtGeometryRings } from './openFreeMapBuildings.ts';
import {
  clipLine, STREET_KINDS, tileBounds, tileOf, tileRect, treesClearOf, WORLD_TREE_ZOOM,
  localToGeo, type GeoPoint, type Street, type StreetKind, type TileKey, type TreeClearings, type WorldTree,
} from './simCore.ts';

/**
 * Half the cleared width of a road, m, by its OpenMapTiles class: its paving and its pavements, so that
 * no trunk stands on either. In downtown Boston the building fronts stand 8 m from the middle of a minor
 * street and 15 m from a primary one's (medians). Others (tracks, paths) keep their trees.
 */
const ROAD_HALF_M: Record<string, number> = {
  motorway: 16, trunk: 14, primary: 13, secondary: 11, tertiary: 10, minor: 8, service: 5, raceway: 9, busway: 7, rail: 5,
};

/** How wide each class is drawn, m: its paving, where the data says nothing. One line of a motorway is one direction. */
const STREET_WIDTH_M: Record<StreetKind, number> = {
  motorway: 14, trunk: 12, primary: 12, secondary: 10, tertiary: 9, minor: 7.5, service: 4.5, raceway: 11, busway: 7,
};

export interface TileRoad { line: [number, number][]; half: number; kind: string; bridge: boolean }
export interface TileClearings extends TreeClearings { roads: TileRoad[] }

interface Feature { type: number; tags: Map<string, string | number | boolean | undefined>; geom: number[] }

/** Each named layer's extent and features. */
function decodeLayers(pbf: Buffer, names: readonly string[]) {
  const layers = new Map<string, { extent: number; features: Feature[] }>();
  const r = new PbReader(pbf);
  while (r.pos < r.end) {
    const tag = r.varint();
    if ((tag >>> 3) !== 3 || (tag & 7) !== 2) { r.skip(tag & 7); continue; }
    const l = new PbReader(r.bytes());
    let name = '', extent = 4096;
    const keys: string[] = [], values: (string | number | boolean | undefined)[] = [], raw: Buffer[] = [];
    while (l.pos < l.end) {
      const t = l.varint(), field = t >>> 3, wire = t & 7;
      if (field === 1 && wire === 2) name = l.bytes().toString('utf8');
      else if (field === 2 && wire === 2) raw.push(l.bytes());
      else if (field === 3 && wire === 2) keys.push(l.bytes().toString('utf8'));
      else if (field === 4 && wire === 2) values.push(decodeValue(l.bytes()));
      else if (field === 5 && wire === 0) extent = l.varint();
      else l.skip(wire);
    }
    if (!names.includes(name)) continue;
    const features = raw.map((buf) => {
      const f = new PbReader(buf);
      const feature: Feature = { type: 0, tags: new Map(), geom: [] };
      while (f.pos < f.end) {
        const t = f.varint(), field = t >>> 3, wire = t & 7;
        if (field === 2 && wire === 2) {
          const sub = new PbReader(f.bytes());
          while (sub.pos < sub.end) { const k = sub.varint(); feature.tags.set(keys[k], values[sub.varint()]); }
        } else if (field === 3 && wire === 0) feature.type = f.varint();
        else if (field === 4 && wire === 2) {
          const sub = new PbReader(f.bytes());
          while (sub.pos < sub.end) feature.geom.push(sub.varint());
        } else f.skip(wire);
      }
      return feature;
    });
    layers.set(name, { extent, features });
  }
  return layers;
}

function decodeValue(buf: Buffer): string | number | boolean | undefined {
  const r = new PbReader(buf);
  while (r.pos < r.end) {
    const t = r.varint(), field = t >>> 3, wire = t & 7;
    if (field === 1 && wire === 2) return r.bytes().toString('utf8');
    if (field === 2 && wire === 5) { const v = r.buf.readFloatLE(r.pos); r.pos += 4; return v; }
    if (field === 3 && wire === 1) { const v = r.buf.readDoubleLE(r.pos); r.pos += 8; return v; }
    if ((field === 4 || field === 5) && wire === 0) return r.varint();
    if (field === 6 && wire === 0) return r.sint();
    if (field === 7 && wire === 0) return r.varint() !== 0;
    r.skip(wire);
  }
  return undefined;
}

const cache = new Map<string, Promise<TileClearings>>();

/**
 * A z14 tile's buildings and roads, in its vector-tile units; none where the map has no tile (open sea).
 * Rejects when the tile could not be had, so that no trees are kept as clear of streets nobody saw.
 */
export function tileClearings(tile: TileKey): Promise<TileClearings> {
  const key = `${tile.z}/${tile.x}/${tile.y}`;
  let found = cache.get(key);
  if (!found) {
    cache.set(key, found = load(tile));
    found.catch(() => cache.delete(key)); // asked again next time
  }
  return found;
}

async function load(tile: TileKey): Promise<TileClearings> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return { extent: 4096, buildings: [], roads: [] };
  const layers = decodeLayers(pbf, ['building', 'transportation']);
  const extent = layers.get('building')?.extent ?? layers.get('transportation')?.extent ?? 4096;
  const { west, east, south, north } = tileBounds(tile);
  const metresPerUnit = (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180) / extent;
  const buildings = (layers.get('building')?.features ?? [])
    .filter((f) => f.type === 3).map((f) => decodeMvtGeometryRings(f.geom));
  const roads = (layers.get('transportation')?.features ?? []).flatMap((f) => {
    const kind = String(f.tags.get('class')), half = ROAD_HALF_M[kind], over = f.tags.get('brunnel');
    if (f.type !== 2 || !half || over === 'tunnel') return [];
    return decodeMvtGeometryRings(f.geom).map((line) => ({ line, half: half / metresPerUnit, kind, bridge: over === 'bridge' }));
  });
  return { extent, buildings, roads };
}

/** A world tile's trees without those on buildings and roads. */
export async function clearTileTrees(tile: TileKey, trees: WorldTree[]): Promise<WorldTree[]> {
  return trees.length ? treesClearOf(trees, await tileClearings(tile)) : trees;
}

export interface Square { x: number; z: number; half: number }

/** What the tiles under a square of a place hold (x, z in the frame of origin, m). */
export async function squareClearings(origin: GeoPoint, { x, z, half }: Square) {
  // North-west and south-east corners: tiles count from the north-west.
  const corner = (dx: number, dz: number) => tileOf(...localToGeo(origin, x + dx, z + dz), WORLD_TREE_ZOOM);
  const from = corner(-half, half), to = corner(half, -half);
  const tiles: TileKey[] = [];
  for (let ty = from.y; ty <= to.y; ty++) for (let tx = from.x; tx <= to.x; tx++) tiles.push({ z: WORLD_TREE_ZOOM, x: tx, y: ty });
  return Promise.all(tiles.map(async (tile) => ({ tile, clearings: await tileClearings(tile) })));
}

/** The streets of those tiles inside the square. Each stretch once: tiles overlap a little, so a line is cut at its tile's edge. */
export function streetsIn(origin: GeoPoint, tiles: Awaited<ReturnType<typeof squareClearings>>, { x, z, half }: Square): Street[] {
  return tiles.flatMap(({ tile, clearings }) => {
    const r = tileRect(origin, tile), w = (r.x1 - r.x0) / clearings.extent, h = (r.z1 - r.z0) / clearings.extent;
    const inside = { x0: Math.max(r.x0, x - half), z0: Math.max(r.z0, z - half), x1: Math.min(r.x1, x + half), z1: Math.min(r.z1, z + half) };
    return clearings.roads.flatMap(({ line, kind, bridge }) => {
      if (!isStreet(kind)) return []; // a railway
      return clipLine(line.map(([px, py]) => [r.x0 + px * w, r.z1 - py * h] as const), inside)
        .map((points): Street => ({ kind, width_m: STREET_WIDTH_M[kind], points, ...(bridge ? { bridge: true as const } : {}) }));
    });
  });
}

const isStreet = (kind: string): kind is StreetKind => (STREET_KINDS as readonly string[]).includes(kind);
