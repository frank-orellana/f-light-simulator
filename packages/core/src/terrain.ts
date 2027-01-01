// Real ground heights for a map, from a terrain file made by geodata
// (pnpm places build, src/place/terrain.ts): square
// chunks over a square on the map's origin, each a grid of heights as fine as its place
// needs (sharp near the places that matter, coarse far away). The grids are already the
// meshes drawn (rtin.ts flattenToMesh), so the physics and the eye agree.
//
// File, little-endian: 'FLTR', Uint16 version (1), Uint16 chunks a side, Float32 chunk side
// (m), Float32 base and Float32 step (m): a height is base + step x its Int16. Then each chunk,
// in rows from the south-west, west to east: Uint8 k (2^k + 1 samples a side), the samples in
// rows from the south, west to east.

export interface TerrainChunk {
  /** Samples a side: 2^k + 1. */
  size: number;
  /** Metres above the map's origin, in rows from the south, west to east. */
  heights: Float32Array;
}

export interface Terrain {
  /** Chunks a side, and the side of each in metres: the terrain is count x chunk square. */
  count: number;
  chunk: number;
  /** Rows from the south-west, west to east. */
  chunks: TerrainChunk[];
  /** How far heights may be off the file's own (its rounding), m. */
  step: number;
}

const MAGIC = 0x52544c46; // 'FLTR'
const VERSION = 1;
const HEADER = 20;

/** Half the side of the square the terrain covers, centred on the origin. */
export const terrainReach = (t: Terrain) => t.count * t.chunk / 2;

/** Ground height at x, z (m), between the samples across their cell; beyond the edge, the edge's. */
export function terrainHeight(t: Terrain, x: number, z: number) {
  const reach = terrainReach(t);
  const u = Math.min(t.count - 1e-9, Math.max(0, (x + reach) / t.chunk));
  const v = Math.min(t.count - 1e-9, Math.max(0, (z + reach) / t.chunk));
  const ci = Math.floor(u), cj = Math.floor(v);
  const { size, heights } = t.chunks[cj * t.count + ci];
  const n = size - 1;
  const fx = (u - ci) * n, fz = (v - cj) * n;
  const ix = Math.min(n - 1, Math.floor(fx)), iz = Math.min(n - 1, Math.floor(fz));
  const tx = fx - ix, tz = fz - iz;
  const at = iz * size + ix;
  const south = heights[at] + (heights[at + 1] - heights[at]) * tx;
  const north = heights[at + size] + (heights[at + size + 1] - heights[at + size]) * tx;
  return south + (north - south) * tz;
}

export function decodeTerrain(buffer: ArrayBuffer): Terrain {
  const data = new DataView(buffer), end = buffer.byteLength;
  if (end < HEADER || data.getUint32(0, true) !== MAGIC || data.getUint16(4, true) !== VERSION) throw new Error('not a terrain file');
  const count = data.getUint16(6, true);
  const chunk = data.getFloat32(8, true), base = data.getFloat32(12, true), step = data.getFloat32(16, true);
  // Farther from the sea's level, or coarser, than any ground: a damaged file, whose heights would be no numbers.
  if (!(count > 0 && chunk > 0 && chunk < Infinity && Math.abs(base) < 1e5 && step > 0 && step < 100)) throw new Error('terrain file: damaged');
  let at = HEADER;
  const chunks: TerrainChunk[] = [];
  for (let i = 0; i < count * count; i++) {
    const size = at < end ? 2 ** data.getUint8(at) + 1 : Infinity;
    at += 1;
    if (at + 2 * size * size > end) throw new Error('terrain file: cut off'); // before there is room made for them
    const heights = new Float32Array(size * size);
    for (let k = 0; k < heights.length; k++, at += 2) heights[k] = base + step * data.getInt16(at, true);
    chunks.push({ size, heights });
  }
  return { count, chunk, chunks, step };
}

/** The file for these chunks, heights rounded to the finest step that holds them. */
export function encodeTerrain(count: number, chunk: number, chunks: readonly TerrainChunk[]): Uint8Array {
  let low = Infinity, high = -Infinity, samples = 0;
  for (const c of chunks) {
    samples += c.heights.length;
    for (const h of c.heights) {
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  const base = (low + high) / 2;
  const step = Math.max(0.01, (high - low) / 65000); // a centimetre, or as fine as Int16 allows
  const buffer = new ArrayBuffer(HEADER + chunks.length + samples * 2);
  const data = new DataView(buffer);
  data.setUint32(0, MAGIC, true);
  data.setUint16(4, VERSION, true);
  data.setUint16(6, count, true);
  data.setFloat32(8, chunk, true);
  data.setFloat32(12, base, true);
  data.setFloat32(16, step, true);
  let at = HEADER;
  for (const c of chunks) {
    data.setUint8(at, Math.log2(c.size - 1));
    at += 1;
    for (const h of c.heights) {
      data.setInt16(at, Math.round((h - base) / step), true);
      at += 2;
    }
  }
  return new Uint8Array(buffer);
}
