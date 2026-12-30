// The United States' own measure of its bare ground today (USGS 3DEP, 1/3 arc second: 10 m; public domain), for
// elevation.ts. The tiles of old that the rest of the world comes from had wharf houses for ground in Boston's
// harbour, 16 m high, and water that sloped between them; here quays are sharp and water is level. It comes in
// files of a degree, half a gigabyte each, of which only the pieces that are needed are read.
import { cached } from './tiles.ts';

const BUCKET = 'https://prd-tnm.s3.amazonaws.com', FOLDER = 'StagedProducts/Elevation/13/TIFF/current/';
/** Bytes at a file's start that hold all that says where its pieces are. */
export const HEAD = 65536;
/** Pieces kept in memory, 1 MB each: a place's width of them, the finest's too (usgsFine.ts). */
const KEPT = 192;
/** Lower than any ground there is: what the files have where nobody measured, m. */
export const NOTHING = -500;

/** Boxes round the states and Puerto Rico: no file is looked for elsewhere. */
const STATES = [[24, 50, -125, -66], [51, 72, -180, -129], [18, 23, -161, -154], [17, 19, -68, -64]] as const;
export const nearUnitedStates = (lat: number, lon: number) => STATES.some(([south, north, west, east]) => lat > south && lat < north && lon > west && lon < east);

/** TIFF's LZW: codes of 9 to 12 bits, each a string seen before (or a byte) and one byte more. */
export function unpackLzw(from: Uint8Array, size: number): Uint8Array {
  const CLEAR = 256, END = 257, out = new Uint8Array(size), starts = new Int32Array(4098), lengths = new Int32Array(4098);
  let at = 0, bit = 0, width = 9, next = END + 1;
  while (at < size) {
    const b = bit >> 3, code = (((from[b] << 16) | ((from[b + 1] ?? 0) << 8) | (from[b + 2] ?? 0)) >> (24 - width - (bit & 7))) & ((1 << width) - 1);
    bit += width;
    if (code === END) break;
    if (code === CLEAR) {
      width = 9;
      next = END + 1;
      continue;
    }
    if (code >= next) throw new Error('LZW: a code of nothing yet');
    const start = at;
    if (code < CLEAR) out[at++] = code;
    else for (let k = 0; k < lengths[code] && at < size; k++) out[at++] = out[starts[code] + k];
    // This string and the first byte of the one after it, which lies right behind it.
    starts[next] = start;
    lengths[next++] = at - start + 1;
    width = next > 2047 ? 12 : next > 1023 ? 11 : next > 511 ? 10 : 9;
  }
  return out;
}

/** Undoes TIFF's third predictor: each row's bytes as differences, all numbers' first bytes before all their second. */
export function floatRows(bytes: Uint8Array, side: number): Float32Array {
  const out = new Float32Array(side * side), one = new DataView(new ArrayBuffer(4));
  for (let r = 0; r < side; r++) {
    const row = bytes.subarray(r * side * 4, (r + 1) * side * 4);
    for (let k = 1; k < row.length; k++) row[k] += row[k - 1];
    for (let i = 0; i < side; i++) {
      for (let k = 0; k < 4; k++) one.setUint8(k, row[k * side + i]);
      out[r * side + i] = one.getFloat32(0);
    }
  }
  return out;
}

export interface Sheet { name: string; url: string; width: number; side: number; across: number; step: number; west: number; north: number; offsets: Uint32Array; sizes: Uint32Array }

/** What a file's head says of it. Its kind is the one the USGS makes all of these in; another is an error. */
export function readHead(head: Buffer, name: string, url: string): Sheet {
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 42) throw new Error(`${url}: not a TIFF`);
  const from = head.readUInt32LE(4), tags = new Map<number, { count: number; at: number; short: number }>();
  for (let i = 0; i < head.readUInt16LE(from); i++) {
    const o = from + 2 + 12 * i;
    tags.set(head.readUInt16LE(o), { count: head.readUInt32LE(o + 4), at: head.readUInt32LE(o + 8), short: head.readUInt16LE(o + 8) });
  }
  const short = (tag: number) => tags.get(tag)?.short, list = (tag: number) => { const { count, at } = tags.get(tag)!; return Uint32Array.from({ length: count }, (_, i) => head.readUInt32LE(at + 4 * i)); };
  if (short(258) !== 32 || short(259) !== 5 || short(317) !== 3 || short(339) !== 3) throw new Error(`${url}: not LZW floats with the third predictor`);
  const width = short(256)!, side = short(322)!, scale = tags.get(33550)!.at, corner = tags.get(33922)!.at;
  return { name, url, width, side, across: Math.ceil(width / side), step: head.readDoubleLE(scale), west: head.readDoubleLE(corner + 24), north: head.readDoubleLE(corner + 32), offsets: list(324), sizes: list(325) };
}

let names: Promise<Set<string>> | undefined;
/** The degrees that there is a file of, by its north-west corner: n43w072. */
const degrees = () => names ??= (async () => {
  const found = new Set<string>();
  for (let page = 0, more = ''; ; page++) {
    const text = (await cached(`usgs/ground/list-${page}.xml`, `${BUCKET}/?list-type=2&delimiter=/&prefix=${encodeURIComponent(FOLDER)}${more}`)).toString();
    for (const [, name] of text.matchAll(/current\/(n\d+w\d+)\//g)) found.add(name);
    const next = /<NextContinuationToken>([^<]+)/.exec(text)?.[1];
    if (!next) return found;
    more = `&continuation-token=${encodeURIComponent(next)}`;
  }
})();

const sheets = new Map<string, Promise<Sheet | undefined>>(), pieces = new Map<string, Promise<Float32Array>>();
/** Fails now, is asked for again next time. */
export function kept<T>(all: Map<string, Promise<T>>, key: string, make: () => Promise<T>, most = Infinity): Promise<T> {
  let one = all.get(key);
  if (!one) {
    all.set(key, one = make());
    one.catch(() => all.delete(key));
    if (all.size > most) all.delete(all.keys().next().value!);
  }
  return one;
}

const sheetAt = (lat: number, lon: number) => {
  const name = `n${String(Math.ceil(lat)).padStart(2, '0')}w${String(Math.ceil(-lon)).padStart(3, '0')}`;
  return kept(sheets, name, async () => {
    if (!(await degrees()).has(name)) return undefined;
    const url = `${BUCKET}/${FOLDER}${name}/USGS_13_${name}.tif`;
    return readHead(await cached(`usgs/ground/${name}/head`, url, [0, HEAD]), name, url);
  });
};
export const piece = (s: Sheet, i: number) => kept(pieces, `${s.name}/${i}`, async () =>
  floatRows(unpackLzw(await cached(`usgs/ground/${s.name}/${i}`, s.url, [s.offsets[i], s.sizes[i]]), s.side ** 2 * 4), s.side), KEPT);

/** The ground's height above the sea, m, or undefined where the United States have not measured it. */
export async function usgsGround(lat: number, lon: number): Promise<number | undefined> {
  if (!nearUnitedStates(lat, lon)) return undefined;
  const s = await sheetAt(lat, lon);
  if (!s) return undefined;
  const x = (lon - s.west) / s.step - 0.5, y = (s.north - lat) / s.step - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
  const at = async (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= s.width || j >= s.width) return NaN;
    return (await piece(s, Math.floor(j / s.side) * s.across + Math.floor(i / s.side)))[(j % s.side) * s.side + i % s.side];
  };
  // Nearly always all four are in one piece: asked for once, as a map's ground is millions of heights.
  const u = x0 % s.side, v = y0 % s.side, k = v * s.side + u, one = u >= 0 && v >= 0 && u + 1 < s.side && v + 1 < s.side && x0 + 1 < s.width && y0 + 1 < s.width
    ? await piece(s, Math.floor(y0 / s.side) * s.across + Math.floor(x0 / s.side)) : undefined;
  const [a, b, c, d] = one ? [one[k], one[k + 1], one[k + s.side], one[k + s.side + 1]] : await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  if (!(Math.min(a, b, c, d) > NOTHING)) return undefined;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
