// Which packs of the distant scenery (tilePacks.ts) a store of maps has, and in which numbered set each one is
// (geodata playerRelease.ts writes it, the game reads it). A release adds only what is new or changed,
// as a set of its own; the others keep their address, so nobody downloads them again.

/** By set, then by group and zoom ("features/14"), then by x: the y's. */
export type PackList = Record<string, Record<string, Record<string, number[]>>>;

/** "features/14/2475/3029.pack": its group and zoom, x and y. */
const partsOf = (path: string): [string, string, number] => {
  const [group, zoom, x, y] = path.split('/');
  return [`${group}/${zoom}`, x, parseInt(y)];
};

/** sets: each pack's path, and its set. */
export function makePackList(sets: ReadonlyMap<string, string>): PackList {
  const list: PackList = {};
  for (const [path, set] of sets) {
    const [layer, x, y] = partsOf(path);
    (((list[set] ??= {})[layer] ??= {})[x] ??= []).push(y);
  }
  return list;
}

/** The set a pack is in; undefined: the store does not have it. */
export function packSet(list: PackList, path: string): string | undefined {
  const [layer, x, y] = partsOf(path);
  for (const set in list) {
    const ys = (list[set] as PackList[string] | null)?.[layer]?.[x]; // kept on the device, it may be damaged
    if (Array.isArray(ys) && ys.includes(y)) return set;
  }
  return undefined;
}
