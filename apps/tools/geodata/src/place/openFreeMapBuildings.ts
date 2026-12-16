// Minimal zero-dependency Mapbox Vector Tile (MVT v2) building reader for OpenFreeMap
// (https://tiles.openfreemap.org/planet -> z14 PBF tiles, ODbL 1.0 / OpenStreetMap).
//
// Extracts building footprint polygons and real `render_height` values from the MVT `building`
// layer, fits each outer ring to its smallest enclosing rectangle in metres, and encodes the
// tile into our compact FLWB v1 binary format (packages/core/src/worldBuildings.ts).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { BUILD_CACHE } from '../paths.ts';
import {
  encodeWorldBuildings, random, tileBounds, type BuildingKind, type TileKey, type WorldBuilding,
} from './simCore.ts';
import { network, sleep } from './tiles.ts';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const UA = 'geodata world buildings baker';
const TILEJSON_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

let cachedTemplate: string | undefined;
/** Whether cachedTemplate was fetched from OpenFreeMap by this process, not read from the cache file. */
let templateFresh = false;

/**
 * The tile URL template from OpenFreeMap's TileJSON, which names a dated planet build. Kept a
 * week in the cache; refresh: fetch it again now (a tile at the old build was missing).
 */
async function getTileUrlTemplate(refresh = false): Promise<string> {
  if (cachedTemplate && !refresh) return cachedTemplate;
  const cacheFile = join(BUILD_CACHE, 'openfreemap', 'tilejson.json');
  if (!refresh && !network.noCache && existsSync(cacheFile)) {
    const age = Date.now() - statSync(cacheFile).mtimeMs;
    if (network.offline || age < TILEJSON_MAX_AGE_MS) {
      const j = JSON.parse(readFileSync(cacheFile, 'utf8')) as { tiles?: string[] };
      if (j.tiles?.[0]) return (cachedTemplate = j.tiles[0]);
    }
  }
  if (network.offline) throw new Error('offline, and OpenFreeMap tilejson not cached');
  const res = await fetch(TILEJSON_URL, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`OpenFreeMap tilejson HTTP ${res.status}`);
  const text = await res.text();
  const j = JSON.parse(text) as { tiles?: string[] };
  if (!j.tiles?.[0]) throw new Error('OpenFreeMap tilejson missing tiles[]');
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, text);
  templateFresh = true;
  return (cachedTemplate = j.tiles[0]);
}

/**
 * The z14 vector tile, from the build cache or OpenFreeMap; null when OpenFreeMap has no tile
 * there (kept as an empty file). Throws when it could not be fetched (offline, errors, or a
 * planet build that is gone), so the caller bakes nothing and asks again next time instead of
 * keeping an empty tile for good.
 */
export async function fetchCachedOpenFreeMapPbf(tile: TileKey): Promise<Buffer | null> {
  const file = join(BUILD_CACHE, 'openfreemap', String(tile.z), String(tile.y), `${tile.x}.pbf`);
  if (!network.noCache && existsSync(file)) {
    const buf = readFileSync(file);
    return buf.length ? buf : null;
  }
  if (network.offline) throw new Error('offline, and OpenFreeMap tile not cached');
  let tpl = await getTileUrlTemplate();
  let status = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const url = tpl.replace('{z}', String(tile.z)).replace('{x}', String(tile.x)).replace('{y}', String(tile.y));
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    status = res.status;
    if (res.status === 404 && !templateFresh) {
      // The cached TileJSON may name a planet build OpenFreeMap has since removed.
      tpl = await getTileUrlTemplate(true);
      continue;
    }
    if (res.status === 404 || res.status === 204) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.alloc(0));
      return null;
    }
    if (res.ok) {
      const raw = Buffer.from(await res.arrayBuffer());
      const buf = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, buf);
      await sleep(30);
      return buf;
    }
    await sleep(1000 * (attempt + 1));
  }
  throw new Error(`OpenFreeMap tile ${tile.z}/${tile.x}/${tile.y}: HTTP ${status}`);
}

// --- Minimal Protobuf & MVT v2 decoder (building layer only) -----------------------------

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

function decodeBuildingLayer(buf: Buffer): RawMvtBuilding[] {
  const r = new PbReader(buf);
  let name = '';
  let extent = 4096;
  const keys: string[] = [];
  const values: (string | number | boolean | undefined)[] = [];
  const rawFeatures: Buffer[] = [];

  while (r.pos < r.end) {
    const tag = r.varint();
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) name = r.bytes().toString('utf8');
    else if (field === 2 && wire === 2) rawFeatures.push(r.bytes());
    else if (field === 3 && wire === 2) keys.push(r.bytes().toString('utf8'));
    else if (field === 4 && wire === 2) values.push(decodeMvtValue(r.bytes()));
    else if (field === 5 && wire === 0) extent = r.varint();
    else r.skip(wire);
  }
  if (name !== 'building') return [];

  const hKey = keys.indexOf('render_height');
  const minHKey = keys.indexOf('render_min_height');
  const out: RawMvtBuilding[] = [];

  for (let fi = 0; fi < rawFeatures.length; fi++) {
    const fr = new PbReader(rawFeatures[fi]);
    let id = fi + 1;
    let type = 0;
    const tags: number[] = [];
    const geom: number[] = [];
    while (fr.pos < fr.end) {
      const tag = fr.varint();
      const field = tag >>> 3, wire = tag & 7;
      if (field === 1 && wire === 0) id = fr.varint();
      else if (field === 2 && wire === 2) {
        const sub = new PbReader(fr.bytes());
        while (sub.pos < sub.end) tags.push(sub.varint());
      } else if (field === 3 && wire === 0) type = fr.varint();
      else if (field === 4 && wire === 2) {
        const sub = new PbReader(fr.bytes());
        while (sub.pos < sub.end) geom.push(sub.varint());
      } else fr.skip(wire);
    }
    if (type !== 3 || !geom.length) continue; // 3 = POLYGON
    let height: number | undefined;
    let minHeight: number | undefined;
    for (let t = 0; t + 1 < tags.length; t += 2) {
      if (tags[t] === hKey && typeof values[tags[t + 1]] === 'number') height = values[tags[t + 1]] as number;
      if (tags[t] === minHKey && typeof values[tags[t + 1]] === 'number') minHeight = values[tags[t + 1]] as number;
    }
    const rings = decodeMvtGeometryRings(geom);
    if (rings.length) out.push({ id, rings, height, minHeight, extent });
  }
  return out;
}

function decodeMvtBuildings(pbf: Buffer): RawMvtBuilding[] {
  const r = new PbReader(pbf);
  while (r.pos < r.end) {
    const tag = r.varint();
    const field = tag >>> 3, wire = tag & 7;
    if (field === 3 && wire === 2) {
      const buildings = decodeBuildingLayer(r.bytes());
      if (buildings.length) return buildings;
    } else {
      r.skip(wire);
    }
  }
  return [];
}

// --- Minimum enclosing rectangle & height heuristics -------------------------------------

type Pt = [number, number];

function ringArea(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  return a / 2;
}

function hull(points: readonly Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

function enclosingRect(points: readonly Pt[]) {
  const h = hull(points);
  let best = { area: Infinity, x: 0, z: 0, width: 0, length: 0, heading: 0 };
  for (let i = 0; i < h.length; i++) {
    const [ax, az] = h[i], [bx, bz] = h[(i + 1) % h.length];
    const angle = Math.atan2(bx - ax, bz - az);
    const sin = Math.sin(angle), cos = Math.cos(angle);
    let minA = Infinity, maxA = -Infinity, minC = Infinity, maxC = -Infinity;
    for (const [x, z] of h) {
      const along = x * sin + z * cos, across = x * cos - z * sin;
      minA = Math.min(minA, along); maxA = Math.max(maxA, along);
      minC = Math.min(minC, across); maxC = Math.max(maxC, across);
    }
    const area = (maxA - minA) * (maxC - minC);
    if (area < best.area) {
      const a = (minA + maxA) / 2, c = (minC + maxC) / 2;
      best = { area, x: a * sin + c * cos, z: a * cos - c * sin, length: maxA - minA, width: maxC - minC, heading: angle };
    }
  }
  if (best.width > best.length) {
    best = { ...best, width: best.length, length: best.width, heading: best.heading + Math.PI / 2 };
  }
  best.heading = ((best.heading % Math.PI) + Math.PI) % Math.PI;
  return best;
}

function classifyBuilding(
  area: number,
  width: number,
  renderHeight: number | undefined,
  rand: () => number,
): { kind: BuildingKind; eave: number; ridge: number } {
  const h = renderHeight && renderHeight >= 2.2 ? renderHeight : undefined;
  if (area < 340 && (!h || h <= 8.5)) {
    const eave = h ?? (area < 60 ? 2.6 : rand() < 0.5 ? 3.2 : 5.6);
    const slope = area < 60 ? 0.55 : 0.45 + rand() * 0.2;
    const ridge = eave + Math.min(3.5, (width / 2) * slope);
    return { kind: 'house', eave, ridge };
  }
  if (h) {
    return { kind: 'building', eave: h, ridge: 0 };
  }
  if (area < 1500) {
    const eave = 6 + rand() * 3;
    return rand() < 0.5
      ? { kind: 'building', eave, ridge: 0 }
      : { kind: 'building', eave, ridge: eave + Math.min(3.2, (width / 2) * 0.25) };
  }
  return { kind: 'building', eave: 8 + rand() * 6, ridge: 0 };
}

/** Bakes a single z14 OpenFreeMap MVT tile into an FLWB v1 binary buffer. */
export async function bakeSingleOpenFreeMapBuildingTile(tile: TileKey): Promise<Uint8Array> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return encodeWorldBuildings([]);
  const raw = decodeMvtBuildings(pbf);
  if (!raw.length) return encodeWorldBuildings([]);

  const { west, east, south, north } = tileBounds(tile);
  const midLat = ((south + north) / 2) * Math.PI / 180;
  const widthM = Math.max(1, (east - west) * 111320 * Math.cos(midLat));
  const heightM = Math.max(1, (north - south) * 111320);

  const out: WorldBuilding[] = [];
  for (const feat of raw) {
    if (feat.minHeight && feat.minHeight > 4) continue; // skip elevated skybridges/upper-only parts
    const ext = feat.extent || 4096;
    for (const ring of feat.rings) {
      if (ring.length < 3) continue;
      // In MVT screen space (y down), outer polygon rings are clockwise (positive signed area).
      if (ringArea(ring) <= 0) continue;
      const pts: Pt[] = ring.map(([mx, my]) => [(mx / ext) * widthM, (1 - my / ext) * heightM]);
      const r = enclosingRect(pts);
      if (r.width < 2.2 || r.length < 2.2) continue;
      const u = r.x / widthM;
      const v = r.z / heightM;
      // Only emit buildings whose centre falls in [0, 1) so border-straddling footprints aren't duplicated.
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const b = classifyBuilding(r.area, r.width, feat.height, random((feat.id ^ out.length) >>> 0));
      out.push({
        u,
        v,
        width: r.width,
        length: r.length,
        heading: r.heading,
        eave: b.eave,
        ridge: b.ridge,
        kind: b.kind,
      });
    }
  }
  return encodeWorldBuildings(out);
}
