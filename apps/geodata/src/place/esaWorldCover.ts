// Minimal Cloud-Optimized GeoTIFF (COG) reader for ESA WorldCover 2021 (10 m global, CC BY 4.0)
// on AWS Open Data S3 (s3://esa-worldcover/v200/2021/map/, no auth required).
//
// Reads only the ~24 KB TIFF header and the specific 1024x1024 Deflate-compressed internal tiles
// intersecting a requested bounding box via HTTP Range requests, caching each piece under
// data/cache/build/worldcover/. An entire airport + 10 km world-tree radius fetches ~100-300 KB
// instead of downloading full 80 MB 3x3-degree GeoTIFFs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { BUILD_CACHE } from '../paths.ts';
import { network, sleep } from './tiles.ts';

const BASE_URL = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map';
const UA = 'geodata place builder';
const INITIAL_HEADER_BYTES = 32768;

/** ESA WorldCover 2021 official class codes (v200). */
export const ESA_CLASS = {
  TREE_COVER: 10,
  SHRUBLAND: 20,
  GRASSLAND: 30,
  CROPLAND: 40,
  BUILT_UP: 50,
  BARE: 60,
  SNOW_ICE: 70,
  WATER: 80,
  HERB_WETLAND: 90,
  MANGROVES: 95,
  MOSS_LICHEN: 100,
} as const;

interface CogIndex {
  tileId: string;
  url: string;
  lat0: number;
  lon0: number;
  width: number;
  height: number;
  tileW: number;
  tileH: number;
  tilesAcross: number;
  offsets: Uint32Array;
  byteCounts: Uint32Array;
}

/** Formats the 3x3-degree ESA WorldCover grid identifier (e.g. N33W120, S03E036). */
export function worldCoverTileId(lat0: number, lon0: number): { tileId: string; url: string } {
  const ns = lat0 >= 0 ? 'N' : 'S';
  const ew = lon0 >= 0 ? 'E' : 'W';
  const tileId = `${ns}${String(Math.abs(lat0)).padStart(2, '0')}${ew}${String(Math.abs(lon0)).padStart(3, '0')}`;
  return { tileId, url: `${BASE_URL}/ESA_WorldCover_10m_2021_v200_${tileId}_Map.tif` };
}

/** Fetches an HTTP byte range with retries and caches it on disk; returns null on 404 (open ocean). */
async function cachedRange(key: string, url: string, start: number, end: number): Promise<Buffer | null> {
  const file = join(BUILD_CACHE, key);
  if (!network.noCache && existsSync(file)) {
    const buf = readFileSync(file);
    return buf.length ? buf : null;
  }
  if (network.offline) throw new Error(`offline, and not cached: ${key}`);
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Range: `bytes=${start}-${end}` } });
    if (res.status === 404) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.alloc(0));
      return null;
    }
    if (res.status === 206 || res.ok) {
      const body = Buffer.from(await res.arrayBuffer());
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, body);
      await sleep(30);
      return body;
    }
    await sleep(1500 * (attempt + 1));
  }
  throw new Error(`ESA WorldCover range fetch failed (${start}-${end}): ${url}`);
}

function parseClassicTiffHeader(buf: Buffer) {
  const le = buf.toString('ascii', 0, 2) === 'II';
  const u16 = (o: number) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o: number) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  if (u16(2) !== 42) throw new Error(`Unsupported TIFF version ${u16(2)}`);
  const ifdOff = u32(4);
  const count = u16(ifdOff);
  let width = 36000, height = 36000, tileW = 1024, tileH = 1024;
  let offsetsOff = 0, offsetsCnt = 0, countsOff = 0, countsCnt = 0;
  for (let i = 0; i < count; i++) {
    const o = ifdOff + 2 + i * 12;
    const tag = u16(o), typ = u16(o + 2), cnt = u32(o + 4);
    const val = typ === 3 && cnt === 1 ? u16(o + 8) : u32(o + 8);
    if (tag === 256) width = val;
    else if (tag === 257) height = val;
    else if (tag === 322) tileW = val;
    else if (tag === 323) tileH = val;
    else if (tag === 324) { offsetsOff = val; offsetsCnt = cnt; }
    else if (tag === 325) { countsOff = val; countsCnt = cnt; }
  }
  const need = Math.max(offsetsOff + offsetsCnt * 4, countsOff + countsCnt * 4);
  return { le, width, height, tileW, tileH, offsetsOff, offsetsCnt, countsOff, countsCnt, need };
}

/** Reusable ESA WorldCover 10 m sampler backed by on-disk + in-memory tile caches. */
export class EsaWorldCoverSampler {
  private indices = new Map<string, CogIndex | null>();
  private blocks = new Map<string, Uint8Array | null>();

  private async loadIndex(lat0: number, lon0: number): Promise<CogIndex | null> {
    const { tileId, url } = worldCoverTileId(lat0, lon0);
    if (this.indices.has(tileId)) return this.indices.get(tileId)!;
    const hdrKey = `worldcover/${tileId}.hdr`;
    let buf = await cachedRange(hdrKey, url, 0, INITIAL_HEADER_BYTES - 1);
    if (!buf) {
      this.indices.set(tileId, null);
      return null;
    }
    let meta = parseClassicTiffHeader(buf);
    if (buf.length < meta.need) {
      // Refetch larger header if the IFD arrays extend past 32 KB.
      const prevNoCache = network.noCache;
      network.noCache = true;
      try {
        buf = await cachedRange(hdrKey, url, 0, meta.need - 1);
      } finally {
        network.noCache = prevNoCache;
      }
      if (!buf || buf.length < meta.need) throw new Error(`Truncated COG header for ${tileId}`);
      meta = parseClassicTiffHeader(buf);
    }
    const u32 = (o: number) => (meta.le ? buf!.readUInt32LE(o) : buf!.readUInt32BE(o));
    const offsets = new Uint32Array(meta.offsetsCnt);
    for (let i = 0; i < meta.offsetsCnt; i++) offsets[i] = u32(meta.offsetsOff + i * 4);
    const byteCounts = new Uint32Array(meta.countsCnt);
    for (let i = 0; i < meta.countsCnt; i++) byteCounts[i] = u32(meta.countsOff + i * 4);
    const idx: CogIndex = {
      tileId,
      url,
      lat0,
      lon0,
      width: meta.width,
      height: meta.height,
      tileW: meta.tileW,
      tileH: meta.tileH,
      tilesAcross: Math.ceil(meta.width / meta.tileW),
      offsets,
      byteCounts,
    };
    this.indices.set(tileId, idx);
    return idx;
  }

  private async loadBlock(idx: CogIndex, tx: number, ty: number): Promise<Uint8Array | null> {
    const key = `${idx.tileId}_${tx}_${ty}`;
    if (this.blocks.has(key)) return this.blocks.get(key)!;
    const tileIdx = ty * idx.tilesAcross + tx;
    const off = idx.offsets[tileIdx] ?? 0;
    const len = idx.byteCounts[tileIdx] ?? 0;
    if (!off || !len) {
      this.blocks.set(key, null);
      return null;
    }
    const compressed = await cachedRange(`worldcover/${key}.z`, idx.url, off, off + len - 1);
    if (!compressed) {
      this.blocks.set(key, null);
      return null;
    }
    const raw = inflateSync(compressed);
    const arr = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    this.blocks.set(key, arr);
    return arr;
  }

  /** Preloads every 1024x1024 COG block intersecting [south, north] x [west, east]. */
  async preloadBBox(south: number, west: number, north: number, east: number): Promise<void> {
    const latMin = Math.floor(south / 3) * 3;
    const latMax = Math.floor(north / 3) * 3;
    const lonMin = Math.floor(west / 3) * 3;
    const lonMax = Math.floor(east / 3) * 3;
    for (let lat0 = latMin; lat0 <= latMax; lat0 += 3) {
      for (let lon0 = lonMin; lon0 <= lonMax; lon0 += 3) {
        const idx = await this.loadIndex(lat0, lon0);
        if (!idx) continue;
        const cWest = Math.max(west, lon0);
        const cEast = Math.min(east, lon0 + 3 - 1e-9);
        const cSouth = Math.max(south, lat0);
        const cNorth = Math.min(north, lat0 + 3 - 1e-9);
        if (cWest > cEast || cSouth > cNorth) continue;
        const px0 = Math.max(0, Math.min(idx.width - 1, Math.floor(((cWest - lon0) / 3) * idx.width)));
        const px1 = Math.max(0, Math.min(idx.width - 1, Math.floor(((cEast - lon0) / 3) * idx.width)));
        const py0 = Math.max(0, Math.min(idx.height - 1, Math.floor(((lat0 + 3 - cNorth) / 3) * idx.height)));
        const py1 = Math.max(0, Math.min(idx.height - 1, Math.floor(((lat0 + 3 - cSouth) / 3) * idx.height)));
        const tx0 = Math.floor(px0 / idx.tileW), tx1 = Math.floor(px1 / idx.tileW);
        const ty0 = Math.floor(py0 / idx.tileH), ty1 = Math.floor(py1 / idx.tileH);
        for (let ty = ty0; ty <= ty1; ty++) {
          for (let tx = tx0; tx <= tx1; tx++) {
            await this.loadBlock(idx, tx, ty);
          }
        }
      }
    }
  }

  /** Synchronously reads the ESA WorldCover class at (lat, lon) after preloadBBox; 0 outside land tiles. */
  sample(lat: number, lon: number): number {
    const lat0 = Math.floor(lat / 3) * 3;
    const lon0 = Math.floor(lon / 3) * 3;
    const { tileId } = worldCoverTileId(lat0, lon0);
    const idx = this.indices.get(tileId);
    if (!idx) return 0;
    const px = Math.max(0, Math.min(idx.width - 1, Math.floor(((lon - lon0) / 3) * idx.width)));
    const py = Math.max(0, Math.min(idx.height - 1, Math.floor(((lat0 + 3 - lat) / 3) * idx.height)));
    const tx = Math.floor(px / idx.tileW), ty = Math.floor(py / idx.tileH);
    const block = this.blocks.get(`${tileId}_${tx}_${ty}`);
    if (!block) return 0;
    return block[(py - ty * idx.tileH) * idx.tileW + (px - tx * idx.tileW)] ?? 0;
  }
}
