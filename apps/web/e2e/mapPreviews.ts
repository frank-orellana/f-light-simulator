// The maps' pictures in the game's list of maps (docs/CONTENT_RELEASES.md, "Pictures of the maps"):
//   pnpm map-previews                    takes them all anew, each from its view in views.json
//   pnpm map-previews kbos ktvl          only these; a map without a view there is shown from its start
//   pnpm map-previews --release practice gives a store's players the pictures there are now, and takes none
// Each is saved in apps/tools/geodata/previews/<slug>.webp, and for a map that is in the app put there too. No place is
// built or gets another version. The maps come from the places server (GEODATA_PORT: another than 8790's).
// To choose a view: pnpm shot --map kbos --preset ultra --eye x,y,z --look x,y,z
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from '../../../scripts/help.ts';
import { PREVIEW_SIZE, savePreview } from '../../tools/geodata/src/place/previews.ts';
import { REPO, syncPreviewsToWeb } from '../../tools/geodata/src/place/sync.ts';
import { devServer, launch, openGame } from './game.ts';

help(import.meta.url);

type View = ({ eye: number[]; look: number[]; fov?: number } | { at: [number, number]; away: number; up: number; sun: string } | { behind: number; above: number }) & { season?: string };
const FROM_START: View = { behind: 350, above: 160 };

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: { release: { type: 'string' } },
});
if (args.release) {
  const { isStoreId, STORES } = await import('../../tools/geodata/src/place/stores.ts');
  const { releasePreviews } = await import('../../tools/geodata/src/place/playerRelease.ts');
  if (!isStoreId(args.release)) throw new Error(`No store ${args.release}; there are ${Object.keys(STORES).join(', ')}`);
  console.log(`${args.release}: ${(await releasePreviews(STORES[args.release])).join(', ') || 'no picture changed'}`);
  process.exit();
}
const views = JSON.parse(readFileSync(join(REPO, 'apps/tools/geodata/previews/views.json'), 'utf8')) as Record<string, View>;

const server = await devServer();
const browser = await launch();
try {
  for (const map of positionals.length ? positionals : Object.keys(views)) {
    const { season = 'summer', ...scene } = views[map] ?? FROM_START;
    // Taken at twice its size, so that its edges are smooth.
    const { page, call } = await openGame(browser, server.url, {
      aircraft: 'tourer', preset: 'ultra', season, map, world: true, size: { width: PREVIEW_SIZE.width * 2, height: PREVIEW_SIZE.height * 2 },
    }).catch((e: unknown) => { throw new Error(`${map}: ${e instanceof Error ? e.message : String(e)}`); });
    await page.addStyleTag({ content: '#app > :not(canvas) { visibility: hidden !important }' });
    await call('show', scene);
    const { name, data } = await savePreview(REPO, map, await page.screenshot());
    console.log(`${name}, ${(data.length / 1024).toFixed(1)} KB`);
    await page.close();
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
const changed = syncPreviewsToWeb();
if (changed.length) console.log(`In the app: ${changed.join(', ')}`);
process.exit();
