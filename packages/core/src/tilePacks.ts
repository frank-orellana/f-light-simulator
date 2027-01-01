// The distant scenery as players download it: packs of neighbouring tiles, a fourth of the files or fewer
// (geodata playerRelease.ts makes them, apps/web render/worldFiles.ts reads them). A pack has four squares that
// make up one of the zoom before, as the ground's finer tiles are always asked for together. In a pack are the
// tiles of a group: what is made with OpenStreetMap, which anyone may reuse, is apart from photos and heights.
// A file: "FLWP", the length of the index (u32, little endian), the index as JSON, [name, bytes] each, then the tiles.

const GROUPS: Record<string, string> = { terrain: 'ground', imagery: 'photo', city: 'city' };
const MAGIC = 0x50574c46;

/** A tile's name without its format: "trees/14/4950/6059.bin?v=2" is trees/14/4950/6059.bin. */
const nameOf = (tile: string) => tile.split('?')[0];

/** The pack a tile is in: "trees/14/4950/6059.bin" is in features/14/2475/3029.pack. A city's own model, up to 4 MB, is alone. */
export function packOf(tile: string): string {
  const [kind, zoom, x, y] = nameOf(tile).split('/'), group = GROUPS[kind] ?? 'features', by = group === 'city' ? 1 : 2;
  return `${group}/${zoom}/${Math.floor(Number(x) / by)}/${Math.floor(parseInt(y) / by)}.pack`;
}

/** The same bytes for the same tiles, in whatever order they come. */
export function writePack(tiles: ReadonlyMap<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const all = [...tiles].sort(([a], [b]) => (a < b ? -1 : 1));
  const index = Uint8Array.from(JSON.stringify(all.map(([name, data]) => [name, data.length])), (c) => c.charCodeAt(0)); // names are ASCII
  const pack = new Uint8Array(8 + index.length + all.reduce((n, [, data]) => n + data.length, 0));
  const head = new DataView(pack.buffer);
  head.setUint32(0, MAGIC, true);
  head.setUint32(4, index.length, true);
  pack.set(index, 8);
  let at = 8 + index.length;
  for (const [, data] of all) { pack.set(data, at); at += data.length; }
  return pack;
}

/** What a pack says is in it: each tile's name and length. */
function indexOf(text: string): [string, number][] {
  let index: unknown;
  try { index = JSON.parse(text); } catch { /* as below */ }
  if (!Array.isArray(index) || !index.every((of) => Array.isArray(of) && typeof of[0] === 'string' && Number.isInteger(of[1]) && of[1] >= 0)) throw new Error('A pack of tiles with a damaged index');
  return index as [string, number][];
}

/** A pack's tiles by name, as views of it. */
export function readPack(pack: Uint8Array<ArrayBuffer>): Map<string, Uint8Array<ArrayBuffer>> {
  const head = new DataView(pack.buffer, pack.byteOffset, pack.byteLength);
  if (pack.length < 8 || head.getUint32(0, true) !== MAGIC) throw new Error('Not a pack of tiles');
  let at = 8 + head.getUint32(4, true);
  const index = indexOf(Array.from(pack.subarray(8, at), (c) => String.fromCharCode(c)).join(''));
  const tiles = new Map(index.map(([name, length]) => [name, pack.subarray(at, at += length)]));
  if (at !== pack.length) throw new Error('A pack of tiles is cut short');
  return tiles;
}

/** A tile in a pack that was read; undefined: there is none. */
export const tileIn = (tiles: ReadonlyMap<string, Uint8Array<ArrayBuffer>>, tile: string) => tiles.get(nameOf(tile));
