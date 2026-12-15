// Where trees do not grow, from OpenStreetMap through OpenFreeMap's z14 vector tiles (the same
// cached tiles the world buildings come from): building footprints and road corridors. Land
// cover is 10 m pixels, so on its own it puts trees on houses and in streets. Used for the
// streamed world trees (worldTrees.ts) only: they sit in the world layer beside the ODbL
// buildings, while a built place's trees (features.ts) keep to its own footprints.
import { fetchCachedOpenFreeMapPbf, PbReader, decodeMvtGeometryRings } from './openFreeMapBuildings.ts';
import {
  tileBounds, treesClearOf, type TileKey, type TreeClearings, type WorldTree,
} from './simCore.ts';

/** Half the cleared width of a road, m, by its OpenMapTiles class; others (tracks, paths) keep their trees. */
const ROAD_HALF_M: Record<string, number> = {
  motorway: 14, trunk: 11, primary: 9, secondary: 8, tertiary: 7, minor: 5.5, service: 4, raceway: 7, busway: 5, rail: 4,
};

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

const cache = new Map<string, Promise<TreeClearings | undefined>>();

/** A z14 tile's buildings and roads, in its vector-tile units; undefined without the tile. */
export function tileClearings(tile: TileKey): Promise<TreeClearings | undefined> {
  const key = `${tile.z}/${tile.x}/${tile.y}`;
  let found = cache.get(key);
  if (!found) cache.set(key, found = load(tile));
  return found;
}

async function load(tile: TileKey): Promise<TreeClearings | undefined> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile).catch(() => null);
  if (!pbf) return undefined;
  const layers = decodeLayers(pbf, ['building', 'transportation']);
  const extent = layers.get('building')?.extent ?? layers.get('transportation')?.extent ?? 4096;
  const { west, east, south, north } = tileBounds(tile);
  const metresPerUnit = (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180) / extent;
  const buildings = (layers.get('building')?.features ?? [])
    .filter((f) => f.type === 3).map((f) => decodeMvtGeometryRings(f.geom));
  const roads = (layers.get('transportation')?.features ?? []).flatMap((f) => {
    const half = ROAD_HALF_M[String(f.tags.get('class'))];
    if (f.type !== 2 || !half || f.tags.get('brunnel') === 'tunnel') return [];
    return decodeMvtGeometryRings(f.geom).map((line) => ({ line, half: half / metresPerUnit }));
  });
  return { extent, buildings, roads };
}

/** A world tile's trees without those on buildings and roads; all of them without the tile. */
export async function clearTileTrees(tile: TileKey, trees: WorldTree[]): Promise<WorldTree[]> {
  const clearings = await tileClearings(tile);
  return clearings ? treesClearOf(trees, clearings) : trees;
}
