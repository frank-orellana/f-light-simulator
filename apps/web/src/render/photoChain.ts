import { ancestorTile, tileName, type TileKey } from '@f-light/core/worldTiles';

/** Keep packaged levels and any streamed detail beyond them. A gap before
 * a bundled photo must never trigger a network request or stall the chain. */
export function photoChain<T extends TileKey>(chain: readonly T[], bundled?: ReadonlyMap<string, string>): readonly T[] {
  if (!bundled?.size) return chain;
  const packed = (t: TileKey) => bundled.has(`tiles/imagery/${t.z}/${t.x}/${t.y}.jpg`);
  let last = chain.length - 1;
  while (last >= 0 && !packed(chain[last])) last--;
  return last < 0 ? chain : chain.filter((t, i) => i >= last || packed(t));
}

/** Whether a window that shows photos up to a zoom takes this one: a finer one only where there is none of that zoom,
 * as over packed photos, whose coarser levels are not asked for (photoChain). */
export const windowTakes = (zoom: number, tile: TileKey, has: (name: string) => boolean) => tile.z <= zoom || !has(tileName(ancestorTile(tile, zoom)));
