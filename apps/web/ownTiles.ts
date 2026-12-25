import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('./public/tiles', import.meta.url));
const folders = (path: string) => (existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name) : []);
/**
 * The layers and zooms of the world's tiles this copy has of its own (public/tiles, not in git): 'terrain/13'.
 * __OWN_TILES__ in every app that draws with src/render: the game, and the track builder (the controller manager has none).
 */
export const ownTiles = (): string[] => folders(dir).flatMap((layer) => folders(`${dir}/${layer}`).map((zoom) => `${layer}/${zoom}`));
