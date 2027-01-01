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

/** How a photo asked for stands; undefined: it was not. */
export type PhotoState = 'loading' | 'ok' | 'missing' | undefined;
/** Whether a window that shows photos up to a zoom takes this one: a finer one only where none of that zoom is there or on its way,
 * as over packed photos, whose coarser levels are not asked for (photoChain). */
export function windowTakes(zoom: number, tile: TileKey, stateOf: (name: string) => PhotoState) {
  if (tile.z <= zoom) return true;
  const state = stateOf(tileName(ancestorTile(tile, zoom)));
  return state === undefined || state === 'missing';
}
