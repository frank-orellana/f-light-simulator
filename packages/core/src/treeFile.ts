// Tree file (TREES.md, Step 5): a map's trees with a header, so the file can grow. It names
// its species, keeps each tree's species id and seed, and sorts the trees by square tile with
// an index, so the renderer (or a worker) can build one tile at a time. Geodata writes it
// (trees.bin) and place.json names it under features.trees with TREE_FILE_FORMAT; the scenery
// and the physics both read it (decodeTrees).
//
// Binary format ('FLTE', little-endian):
//   Header (36 bytes):
//     0  'FLTE' (4 ASCII)            4  version, Uint16 = 1       6  species count, Uint16
//     8  origin x, Float64 (m)       16 origin z, Float64 (m)     24 tile size, Float32 (m)
//     28 tile count, Uint32          32 tree count, Uint32
//   Species table: per species, name length (Uint8) and its ASCII name; then zero bytes to a
//     multiple of 4.
//   Tile index, 12 bytes a tile, in the trees' order (by iz, then ix):
//     ix, iz: Int16 (tile column and row from the origin: floor(offset / tile size))
//     first, count: Uint32 (the tile's trees in the tree list)
//   Trees, 8 bytes each: x, z: Int16 (dm from the origin), height: Uint16 (dm),
//     species: Uint8 (into the table), seed: Uint8 (the tree's own random choices).
import type { FileTree, Tree } from './map.ts';

export const TREE_FILE_VERSION = 1;
/** The format place.json names the file with (features.trees.format), as terrain has 'FLTR'. */
export const TREE_FILE_FORMAT = 'FLTE' as const;
/** The species geodata writes, each at its FileTree.kind (shape + 2 x place). */
export const TREE_SPECIES = [
  'broadleaf', 'conifer', 'swamp broadleaf', 'swamp conifer', 'scrub broadleaf', 'scrub conifer',
] as const;
const MAGIC = [0x46, 0x4c, 0x54, 0x45]; // 'FLTE'
const HEADER_BYTES = 36;
const TILE_BYTES = 12;
const TREE_BYTES = 8;

/** A tree in the file: x, z in the map's frame (metres, the origin added back), height in m. */
export interface TreeRecord extends Tree {
  /** Index into the file's species. */
  species: number;
  /** 0 to 255: the tree's own random choices (turn, lean, size). */
  seed: number;
}

/** A tile's trees: trees[first] to trees[first + count - 1]. */
export interface TreeTile { ix: number; iz: number; first: number; count: number }

export interface TreeFile {
  /** Where tree offsets and tiles are counted from, in the map's frame (m). */
  origin: { x: number; z: number };
  /** A square tile's side (m). */
  tileSize: number;
  /** Species names ('oak', 'pine'…, ASCII), as TreeRecord.species counts them. */
  species: string[];
  /** Tiles with trees, by iz then ix. */
  tiles: TreeTile[];
  /** Every tree, tile by tile. */
  trees: TreeRecord[];
}

export type TreeFileInput = Omit<TreeFile, 'tiles'>;

const decimetres = (v: number) => Math.round(v * 10);

/**
 * The file for these trees: sorted by tile (a tile's trees keep their order) with the index.
 * Throws when a tree does not fit: more than 3276.7 m from the origin, taller than 6553.5 m,
 * a species not in the table or a seed outside 0 to 255.
 */
export function encodeTreeFile(input: TreeFileInput): Uint8Array {
  const { origin, tileSize, species, trees } = input;
  if (!(tileSize > 0)) throw new Error(`tree file: tile size ${tileSize}`);
  if (species.length > 255) throw new Error('tree file: more than 255 species');
  const names = species.map((s, i) => {
    if (!/^[\x20-\x7e]{1,255}$/.test(s)) throw new Error(`tree file: species ${i} name`);
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  });
  const items = trees.map((t, i) => {
    const dx = decimetres(t.x - origin.x), dz = decimetres(t.z - origin.z), h = decimetres(t.height);
    if (Math.abs(dx) > 32767 || Math.abs(dz) > 32767) throw new Error(`tree file: tree ${i} too far from the origin`);
    if (h < 0 || h > 65535) throw new Error(`tree file: tree ${i} height ${t.height}`);
    if (!Number.isInteger(t.species) || t.species < 0 || t.species >= species.length) throw new Error(`tree file: tree ${i} species ${t.species}`);
    if (!Number.isInteger(t.seed) || t.seed < 0 || t.seed > 255) throw new Error(`tree file: tree ${i} seed ${t.seed}`);
    // The tile from the stored position, so a reader putting it back gets the same tile.
    const ix = Math.floor(dx / 10 / tileSize), iz = Math.floor(dz / 10 / tileSize);
    if (Math.abs(ix) > 32767 || Math.abs(iz) > 32767) throw new Error(`tree file: tree ${i} tile out of range`);
    return { dx, dz, h, ix, iz, t, i };
  });
  items.sort((a, b) => a.iz - b.iz || a.ix - b.ix || a.i - b.i);
  const tiles: TreeTile[] = [];
  items.forEach((it, n) => {
    const last = tiles.at(-1);
    if (last && last.ix === it.ix && last.iz === it.iz) last.count++;
    else tiles.push({ ix: it.ix, iz: it.iz, first: n, count: 1 });
  });
  const table = names.reduce((sum, n) => sum + 1 + n.length, 0);
  const tilesAt = HEADER_BYTES + Math.ceil(table / 4) * 4;
  const treesAt = tilesAt + tiles.length * TILE_BYTES;
  const bytes = new Uint8Array(treesAt + items.length * TREE_BYTES);
  const view = new DataView(bytes.buffer);
  bytes.set(MAGIC, 0);
  view.setUint16(4, TREE_FILE_VERSION, true);
  view.setUint16(6, species.length, true);
  view.setFloat64(8, origin.x, true);
  view.setFloat64(16, origin.z, true);
  view.setFloat32(24, tileSize, true);
  view.setUint32(28, tiles.length, true);
  view.setUint32(32, items.length, true);
  let off = HEADER_BYTES;
  for (const n of names) { bytes[off++] = n.length; bytes.set(n, off); off += n.length; }
  tiles.forEach((tile, n) => {
    const at = tilesAt + n * TILE_BYTES;
    view.setInt16(at, tile.ix, true);
    view.setInt16(at + 2, tile.iz, true);
    view.setUint32(at + 4, tile.first, true);
    view.setUint32(at + 8, tile.count, true);
  });
  items.forEach((it, n) => {
    const at = treesAt + n * TREE_BYTES;
    view.setInt16(at, it.dx, true);
    view.setInt16(at + 2, it.dz, true);
    view.setUint16(at + 4, it.h, true);
    view.setUint8(at + 6, it.t.species);
    view.setUint8(at + 7, it.t.seed);
  });
  return bytes;
}

function asBytes(buffer: ArrayBuffer | ArrayBufferView): Uint8Array {
  return buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/** Reads a tree file; throws on a wrong magic, another version or a damaged file. */
export function decodeTreeFile(buffer: ArrayBuffer | ArrayBufferView): TreeFile {
  const bytes = asBytes(buffer);
  if (bytes.byteLength < 4 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('tree file: bad magic');
  if (bytes.byteLength < HEADER_BYTES) throw new Error('tree file: truncated header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== TREE_FILE_VERSION) throw new Error(`tree file: unsupported version ${version}`);
  const speciesCount = view.getUint16(6, true);
  const origin = { x: view.getFloat64(8, true), z: view.getFloat64(16, true) };
  const tileSize = view.getFloat32(24, true);
  const tileCount = view.getUint32(28, true), treeCount = view.getUint32(32, true);
  if (!(Math.abs(origin.x) < 1e7 && Math.abs(origin.z) < 1e7 && tileSize > 0 && tileSize < Infinity)) throw new Error('tree file: damaged header');
  const species: string[] = [];
  let off = HEADER_BYTES;
  for (let i = 0; i < speciesCount; i++) {
    if (off >= bytes.byteLength) throw new Error('tree file: truncated species');
    const n = bytes[off++];
    if (off + n > bytes.byteLength) throw new Error('tree file: truncated species');
    species.push(String.fromCharCode(...bytes.subarray(off, off + n)));
    off += n;
  }
  const tilesAt = HEADER_BYTES + Math.ceil((off - HEADER_BYTES) / 4) * 4;
  const treesAt = tilesAt + tileCount * TILE_BYTES;
  if (treesAt + treeCount * TREE_BYTES > bytes.byteLength) throw new Error('tree file: truncated');
  const tiles: TreeTile[] = new Array(tileCount);
  for (let i = 0; i < tileCount; i++) {
    const at = tilesAt + i * TILE_BYTES;
    tiles[i] = { ix: view.getInt16(at, true), iz: view.getInt16(at + 2, true), first: view.getUint32(at + 4, true), count: view.getUint32(at + 8, true) };
    if (tiles[i].first + tiles[i].count > treeCount) throw new Error(`tree file: tile ${i} past the trees`);
  }
  const trees: TreeRecord[] = new Array(treeCount);
  for (let i = 0; i < treeCount; i++) {
    const at = treesAt + i * TREE_BYTES;
    if (view.getUint8(at + 6) >= speciesCount) throw new Error(`tree file: tree ${i} of no species`);
    trees[i] = {
      x: origin.x + view.getInt16(at, true) / 10,
      z: origin.z + view.getInt16(at + 2, true) / 10,
      height: view.getUint16(at + 4, true) / 10,
      species: view.getUint8(at + 6),
      seed: view.getUint8(at + 7),
    };
  }
  return { origin, tileSize, species, tiles, trees };
}

/** A tree file's trees as the scenery and the physics take them; throws on a species not in TREE_SPECIES. */
export function decodeTrees(buffer: ArrayBuffer | ArrayBufferView): FileTree[] {
  const file = decodeTreeFile(buffer);
  const kinds = file.species.map((name) => {
    const kind = (TREE_SPECIES as readonly string[]).indexOf(name);
    if (kind < 0) throw new Error(`tree file: unknown species '${name}'`);
    return kind;
  });
  return file.trees.map(({ x, z, height, species, seed }) => ({ x, z, height, kind: kinds[species], seed }));
}

/** The tile a map point is in (column, row from the file's origin). */
export function treeTileAt(file: Pick<TreeFile, 'origin' | 'tileSize'>, x: number, z: number) {
  return { ix: Math.floor((x - file.origin.x) / file.tileSize), iz: Math.floor((z - file.origin.z) / file.tileSize) };
}

/** The trees of the tile at column ix, row iz; none if it has none. */
export function treesInTile(file: TreeFile, ix: number, iz: number): TreeRecord[] {
  // Tiles are sorted by iz then ix: a binary search.
  let lo = 0, hi = file.tiles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, t = file.tiles[mid];
    const order = t.iz - iz || t.ix - ix;
    if (order === 0) return file.trees.slice(t.first, t.first + t.count);
    if (order < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return [];
}
