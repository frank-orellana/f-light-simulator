// A laser scan's points, piece by piece, from the two kinds that are read: Entwine point tiles (the
// American scans, a folder of small files) and COPC (Switzerland's, a file a km² whose pieces are
// asked for by their place in it). For lidar.ts.
import type { LazPerf } from 'laz-perf';
import { fromLv95 } from './swissCoordinates.ts';
import { cached } from './tiles.ts';

export type LatLon = readonly [lat: number, lon: number];
export interface Points {
  count: number;
  /** The next point's place on the scan's map, its height, m, and its mark. */
  next(): { x: number; y: number; height: number; kind: number };
  /** A place on the scan's map, in degrees. */
  at(x: number, y: number): LatLon;
  free(): void;
}
export type Piece = (laz: LazPerf) => Promise<Points>;
export interface Bounds { west: number; south: number; east: number; north: number }

const R = 6378137, DEG = 180 / Math.PI;
const mx = (lon: number) => R * lon / DEG, my = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + lat / DEG / 2));
const fromMercator = (x: number, y: number): LatLon => [(2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * DEG, x / R * DEG];

/** The pieces that meet one of the boxes, down to a level. scan: a folder with / at its end, or a STAC collection's items. */
export const scanPieces = (scan: string, project: string, boxes: readonly Bounds[], depth = Infinity): Promise<Piece[]> =>
  (scan.endsWith('/') ? entwine : swissSheets)(scan, project, boxes, depth);

/** A decoder's points: its record is in the file's own units. */
function points(laz: LazPerf, decoder: { getPoint(to: number): void; delete(): void }, from: number, header: Buffer, count: number, at: Points['at']): Points {
  const wide = (header[104] & 63) >= 6, size = header.readUInt16LE(105), to = laz._malloc(size);
  const scale = [131, 139, 147].map((o) => header.readDoubleLE(o)), shift = [155, 163, 171].map((o) => header.readDoubleLE(o));
  return {
    count, at,
    next() {
      decoder.getPoint(to);
      const d = new DataView(laz.HEAPU8.buffer, to, size), of = (k: 0 | 1 | 2) => d.getInt32(4 * k, true) * scale[k] + shift[k];
      return { x: of(0), y: of(1), height: of(2), kind: wide ? d.getUint8(16) : d.getUint8(15) & 31 };
    },
    free() { decoder.delete(); laz._free(from); laz._free(to); },
  };
}

async function entwine(scan: string, project: string, boxes: readonly Bounds[], depth: number): Promise<Piece[]> {
  const get = async (path: string) => JSON.parse((await cached(`lidar/${project}/${path}`, `${scan}${path}`)).toString());
  const { bounds } = await get('ept.json') as { bounds: number[] }, side = bounds[3] - bounds[0], keys: string[] = [];
  const around = boxes.map((b) => [mx(b.west), my(b.south), mx(b.east), my(b.north)]);
  const list = async (under: string): Promise<void> => {
    for (const [key, count] of Object.entries(await get(`ept-hierarchy/${under}.json`) as Record<string, number>)) {
      const [d, x, y] = key.split('-').map(Number), s = side / 2 ** d, a = bounds[0] + x * s, b = bounds[1] + y * s;
      if (d > depth || !around.some((r) => a <= r[2] && a + s >= r[0] && b <= r[3] && b + s >= r[1])) continue;
      if (count > 0) keys.push(key); else if (count < 0 && key !== under) await list(key);
    }
  };
  await list('0-0-0-0');
  return keys.map((key) => async (laz) => {
    const file = await cached(`lidar/${project}/${key}.laz`, `${scan}ept-data/${key}.laz`), from = laz._malloc(file.length), zip = new laz.LASZip();
    laz.HEAPU8.set(file, from);
    zip.open(from, file.length);
    return points(laz, zip, from, file, zip.getCount(), fromMercator);
  });
}

async function swissSheets(scan: string, project: string, boxes: readonly Bounds[], depth: number): Promise<Piece[]> {
  const sheets = new Map<string, string>();
  for (const b of boxes) {
    const box = [b.west, b.south, b.east, b.north].map((v) => v.toFixed(5)).join();
    const { features } = JSON.parse((await cached(`lidar/${project}/sheets-${box}.json`, `${scan}?bbox=${box}&limit=100`)).toString()) as { features: { id: string; assets: Record<string, { href: string }> }[] };
    // A sheet's latest edition is the last by name.
    for (const url of features.flatMap((f) => Object.values(f.assets).map((a) => a.href)).filter((u) => u.endsWith('.copc.laz')).sort()) sheets.set(/_(\d+-\d+)_/.exec(url)![1], url);
  }
  return (await Promise.all([...sheets].map(async ([sheet, url]) => {
    const part = (from: number, bytes: number) => cached(`lidar/${project}/${sheet}-${from}.part`, url, [from, bytes]);
    // The file's header, then what COPC adds to it: where the list of pieces is.
    const header = await part(0, 589), found: { from: number; bytes: number; count: number }[] = [];
    const list = async (from: number, bytes: number): Promise<void> => {
      const page = await part(from, bytes);
      for (let i = 0; i < page.length; i += 32) {
        const at = Number(page.readBigUInt64LE(i + 16)), size = page.readInt32LE(i + 24), count = page.readInt32LE(i + 28);
        if (page.readInt32LE(i) > depth) continue;
        if (count < 0) await list(at, size); else if (count) found.push({ from: at, bytes: size, count });
      }
    };
    await list(Number(header.readBigUInt64LE(469)), Number(header.readBigUInt64LE(477)));
    // Over one km the Swiss map is as good as straight.
    const [e, n] = sheet.split('-').map((v) => +v * 1000), o = fromLv95(e, n), a = fromLv95(e + 1000, n), b = fromLv95(e, n + 1000);
    const at = (x: number, y: number): LatLon => {
      const u = (x - e) / 1000, v = (y - n) / 1000;
      return [o.lat + u * (a.lat - o.lat) + v * (b.lat - o.lat), o.lon + u * (a.lon - o.lon) + v * (b.lon - o.lon)];
    };
    return found.map(({ from, bytes, count }): Piece => async (laz) => {
      const piece = await part(from, bytes), to = laz._malloc(piece.length), decoder = new laz.ChunkDecoder();
      laz.HEAPU8.set(piece, to);
      decoder.open(header[104] & 63, header.readUInt16LE(105), to);
      return points(laz, decoder, to, header, count, at);
    });
  }))).flat();
}
