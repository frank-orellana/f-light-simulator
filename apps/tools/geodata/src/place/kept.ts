import type { TileKey } from './simCore.ts';

/** Keeps the last so many answers, of tiles of one zoom. */
export function kept<T>(most: number, make: (tile: TileKey) => Promise<T>) {
  const found = new Map<string, Promise<T>>();
  return (tile: TileKey) => {
    const key = `${tile.x}/${tile.y}`;
    let one = found.get(key);
    if (one) found.delete(key); else (one = make(tile)).catch(() => found.delete(key)); // asked again next time
    found.set(key, one);
    if (found.size > most) found.delete(found.keys().next().value!);
    return one;
  };
}
