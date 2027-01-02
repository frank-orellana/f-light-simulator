// Minimal zero-dependency Mapbox Vector Tile (MVT v2) building reader for OpenFreeMap
// (z14 tiles of its weekly file of the whole world, ODbL 1.0 / OpenStreetMap).
//
// Extracts building footprint polygons and real `render_height` values from the MVT `building`
// layer, turns each outer ring into boxes in metres (footprints.ts), and encodes the tile into
// our compact FLWB binary format (packages/core/src/worldBuildings.ts).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keepFile } from '../keepFile.ts';
import { BUILD_CACHE } from '../paths.ts';
import { planetTile } from '../planetFile.ts';
import {
  encodeWorldBuildings, random, tileBounds, type BuildingKind, type TileKey, type WorldBuilding,
} from './simCore.ts';
import { boxes, joinRoofs, rectangle, rise, separate, type Footprint, type Part, type Point } from './footprints.ts';
import { raise, restsOfMap, UNKNOWN, type Standing } from './mapHeights.ts';
import { network, sleep } from './tiles.ts';

/**
 * The vector tile, from the build cache or OpenFreeMap's weekly file (planetFile.ts); null when that has no tile
 * there (kept as an empty file). Throws when it could not be read (offline, errors), so the caller bakes
 * nothing and asks again next time instead of keeping an empty tile for good.
 */
export async function fetchCachedOpenFreeMapPbf(tile: TileKey): Promise<Buffer | null> {
  const file = join(BUILD_CACHE, 'openfreemap', String(tile.z), String(tile.y), `${tile.x}.pbf`);
  if (!network.noCache && existsSync(file)) {
    const buf = readFileSync(file);
    return buf.length ? buf : null;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const buf = await planetTile(tile, network.offline);
      keepFile(file, buf ?? Buffer.alloc(0));
      return buf ?? null;
    } catch (err) {
      if (network.offline || attempt === 3) throw new Error(`OpenFreeMap tile ${tile.z}/${tile.x}/${tile.y}: ${(err as Error).message}`, { cause: err });
      await sleep(1000 * attempt);
    }
  }
}

// --- Minimal Protobuf & MVT v2 decoder: every layer the place builder reads (buildings, aeroways, roads, water) ---

export class PbReader {
  readonly buf: Buffer;
  pos: number;
  readonly end: number;
  constructor(buf: Buffer, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
  }
  varint(): number {
    let result = 0, shift = 0;
    while (this.pos < this.end) {
      const b = this.buf[this.pos++];
      if (shift < 28) result |= (b & 0x7f) << shift;
      else result += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return result;
      shift += 7;
    }
    return result;
  }
  sint(): number {
    const n = this.varint();
    return (n >>> 1) ^ -(n & 1);
  }
  bytes(): Buffer {
    const len = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else this.pos = this.end;
  }
}

export function decodeMvtValue(buf: Buffer): string | number | boolean | undefined {
  const r = new PbReader(buf);
  while (r.pos < r.end) {
    const tag = r.varint();
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) return r.bytes().toString('utf8');
    if (field === 2 && wire === 5) { const v = r.buf.readFloatLE(r.pos); r.pos += 4; return v; }
    if (field === 3 && wire === 1) { const v = r.buf.readDoubleLE(r.pos); r.pos += 8; return v; }
    if (field === 4 && wire === 0) return r.varint();
    if (field === 5 && wire === 0) return r.varint();
    if (field === 6 && wire === 0) return r.sint();
    if (field === 7 && wire === 0) return r.varint() !== 0;
    r.skip(wire);
  }
  return undefined;
}

/** A vector tile's feature: its id (field 1, when the tile has one), geometry type, tags and raw geometry commands. */
export interface MvtFeature { id?: number; type: number; tags: Map<string, string | number | boolean | undefined>; geom: number[] }

/** Each named layer's extent and features. */
export function decodeLayers(pbf: Buffer, names: readonly string[]) {
  const layers = new Map<string, { extent: number; features: MvtFeature[] }>();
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
      else if (field === 4 && wire === 2) values.push(decodeMvtValue(l.bytes()));
      else if (field === 5 && wire === 0) extent = l.varint();
      else l.skip(wire);
    }
    if (!names.includes(name)) continue;
    const features = raw.map((buf) => {
      const f = new PbReader(buf);
      const feature: MvtFeature = { type: 0, tags: new Map(), geom: [] };
      while (f.pos < f.end) {
        const t = f.varint(), field = t >>> 3, wire = t & 7;
        if (field === 1 && wire === 0) feature.id = f.varint();
        else if (field === 2 && wire === 2) {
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

/** Signed area of a ring in tile space (y down): > 0 means an outer ring, < 0 a hole. */
export function ringArea(pts: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  return a / 2;
}

interface RawMvtBuilding {
  id: number;
  rings: [number, number][][];
  height?: number;
  minHeight?: number;
  extent: number;
}

export function decodeMvtGeometryRings(geom: number[]): [number, number][][] {
  const rings: [number, number][][] = [];
  let cur: [number, number][] | null = null;
  let x = 0, y = 0;
  let i = 0;
  while (i < geom.length) {
    const cmdInt = geom[i++];
    const cmd = cmdInt & 7;
    const count = cmdInt >>> 3;
    if (cmd === 1) {
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        x += (geom[i] >>> 1) ^ -(geom[i] & 1);
        y += (geom[i + 1] >>> 1) ^ -(geom[i + 1] & 1);
        i += 2;
        cur = [[x, y]];
        rings.push(cur);
      }
    } else if (cmd === 2) {
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        x += (geom[i] >>> 1) ^ -(geom[i] & 1);
        y += (geom[i + 1] >>> 1) ^ -(geom[i + 1] & 1);
        i += 2;
        cur?.push([x, y]);
      }
    } else if (cmd === 7) {
      cur = null;
    } else {
      break;
    }
  }
  return rings;
}

function decodeMvtBuildings(pbf: Buffer): RawMvtBuilding[] {
  const layer = decodeLayers(pbf, ['building']).get('building');
  const out: RawMvtBuilding[] = [];
  layer?.features.forEach((f, i) => {
    if (f.type !== 3 || !f.geom.length) return; // 3 = POLYGON
    const height = f.tags.get('render_height'), minHeight = f.tags.get('render_min_height');
    const rings = decodeMvtGeometryRings(f.geom);
    if (rings.length) {
      out.push({
        id: f.id ?? i + 1, rings, extent: layer.extent,
        height: typeof height === 'number' ? height : undefined, minHeight: typeof minHeight === 'number' ? minHeight : undefined,
      });
    }
  });
  return out;
}

// --- Height heuristics -------------------------------------


function classifyBuilding(
  area: number,
  renderHeight: number | undefined,
  rand: () => number,
): Pick<Part, 'eave' | 'roof'> & { kind: BuildingKind } {
  const h = renderHeight && renderHeight >= 2.2 ? renderHeight : undefined;
  if (area < 340 && (!h || h <= 8.5)) {
    const eave = h ?? (area < 60 ? 2.6 : rand() < 0.5 ? 3.2 : 5.6);
    const slope = area < 60 ? 0.55 : 0.45 + rand() * 0.2;
    return { kind: 'house', eave, roof: { slope, highest: 3.5 } };
  }
  if (h) {
    return { kind: 'building', eave: h };
  }
  if (area < 1500) {
    const eave = 6 + rand() * 3;
    return rand() < 0.5
      ? { kind: 'building', eave }
      : { kind: 'building', eave, roof: { slope: 0.25, highest: 3.2 } };
  }
  return { kind: 'building', eave: 8 + rand() * 6 };
}

/** Bakes a single z14 OpenFreeMap MVT tile into an FLWB binary buffer. scan: of a city, what stands in its laser scan; cover: where its own model has buildings. */
export async function bakeSingleOpenFreeMapBuildingTile(tile: TileKey, { scan, cover }: { scan?: Standing; cover?: Uint8Array } = {}): Promise<Uint8Array> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return encodeWorldBuildings([]);
  const raw = decodeMvtBuildings(pbf);
  if (!raw.length) return encodeWorldBuildings([]);

  const { west, east, south, north } = tileBounds(tile);
  const midLat = ((south + north) / 2) * Math.PI / 180;
  const widthM = Math.max(1, (east - west) * 111320 * Math.cos(midLat));
  const heightM = Math.max(1, (north - south) * 111320);

  const found: (Footprint & { kind: BuildingKind })[] = [];
  /** Those that the map knows no height of. */
  const unknown: Footprint[] = [];
  for (const feat of raw) {
    if (feat.minHeight && feat.minHeight > 4) continue; // skip elevated skybridges/upper-only parts
    const ext = feat.extent || 4096;
    for (const ring of feat.rings) {
      if (ring.length < 3) continue;
      // In MVT screen space (y down), outer polygon rings are clockwise (positive signed area).
      if (ringArea(ring) <= 0) continue;
      const pts = ring.map(([mx, my]): Point => [(mx / ext) * widthM, (1 - my / ext) * heightM]);
      const r = rectangle(pts);
      if (r.width < 2.2 || r.length < 2.2) continue;
      // Only emit buildings whose centre falls in [0, 1) so border-straddling footprints aren't duplicated.
      if (r.x < 0 || r.x >= widthM || r.z < 0 || r.z >= heightM) continue;
      const { kind, ...height } = classifyBuilding(r.width * r.length, feat.height, random((feat.id ^ found.length) >>> 0));
      const building = { kind, measured: !!feat.height, parts: boxes(pts).map((box) => ({ ...box, ...height })) };
      if ((feat.height ?? UNKNOWN) === UNKNOWN) unknown.push(building);
      found.push(building);
    }
  }
  separate(found);
  // Once it is settled what stands where: of two that overlap, the one whose height the map knows keeps its place.
  if (scan) for (const building of unknown) await raise(building, scan);
  const rests = scan && cover ? await restsOfMap(found.flatMap((b) => b.parts), cover, scan, widthM, heightM) : [];
  found.push(...rests.map((part): (typeof found)[number] => ({ kind: 'building', measured: true, parts: [part] })));
  const out: WorldBuilding[] = [];
  for (const b of found) {
    joinRoofs(b);
    let first = true;
    for (const p of b.parts) {
      const u = p.x / widthM, v = p.z / heightM;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue; // a part's place is kept inside its tile
      out.push({
        u, v, width: p.width, length: p.length, heading: p.heading, eave: p.eave,
        ridge: p.roof ? p.eave + rise(p) : 0, kind: b.kind, ...(first ? {} : { joined: true }),
      });
      first = false;
    }
  }
  return encodeWorldBuildings(out);
}
