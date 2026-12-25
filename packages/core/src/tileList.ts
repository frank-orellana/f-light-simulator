// Which tiles of the distant scenery a store of maps has, and in which numbered set each one is
// (geodata playerRelease.ts writes it, the game reads it). A release adds only what is new or changed,
// as a set of its own; the others keep their address, so nobody downloads them again.

/** By set, then by kind and zoom ("trees/14"), then by x: the y's. */
export type TileList = Record<string, Record<string, Record<string, number[]>>>;

/** "trees/14/4950/6059.bin?v=2": its kind and zoom, x and y. */
const partsOf = (path: string): [string, string, number] => {
  const [kind, zoom, x, y] = path.split('/');
  return [`${kind}/${zoom}`, x, parseInt(y)];
};

/** sets: each tile's path (kind/z/x/y with its extension), and its set. */
export function packTileList(sets: ReadonlyMap<string, string>): TileList {
  const list: TileList = {};
  for (const [path, set] of sets) {
    const [layer, x, y] = partsOf(path);
    (((list[set] ??= {})[layer] ??= {})[x] ??= []).push(y);
  }
  return list;
}

/** The set a tile is in; undefined: the store does not have it. */
export function tileSet(list: TileList, path: string): string | undefined {
  const [layer, x, y] = partsOf(path);
  for (const set in list) if (list[set][layer]?.[x]?.includes(y)) return set;
  return undefined;
}
