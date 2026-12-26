import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** For a layer's zoom ('terrain/13') of the tiles named, the first and last column and row there are: [x0, x1, y0, y1]. */
export type TileAreas = Record<string, [number, number, number, number]>;

/** The area that tiles named 'terrain/13/2466/3037.bin' cover, by layer and zoom; with what other areas do. */
export function tileAreas(names: readonly string[], others: TileAreas = {}): TileAreas {
  const areas = structuredClone(others);
  for (const name of names) {
    const [layer, zoom, column, row] = name.split('/'), x = parseInt(column, 10), y = parseInt(row, 10);
    if (Number.isNaN(x) || Number.isNaN(y)) continue;
    const area = areas[`${layer}/${zoom}`] ??= [x, x, y, y];
    area[0] = Math.min(area[0], x);
    area[1] = Math.max(area[1], x);
    area[2] = Math.min(area[2], y);
    area[3] = Math.max(area[3], y);
  }
  return areas;
}

const dir = fileURLToPath(new URL('./public/tiles', import.meta.url));
/**
 * The world's tiles this copy has of its own (public/tiles, not in git), as areas; with those packed into an app.
 * __OWN_TILES__ in every app that draws with src/render: the game, and the track builder (the controller manager has none).
 */
export const ownTiles = (packed: TileAreas = {}): TileAreas =>
  tileAreas(existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((name) => name.replaceAll('\\', '/')) : [], packed);
