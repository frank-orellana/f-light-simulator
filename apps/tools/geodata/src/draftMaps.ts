// Gives the test builds the maps as they are built here now: each goes to the Test store as a draft; players' maps stay as they are.
//   pnpm places drafts                     every map that has a draft there
//   pnpm places drafts kbos hoover-dam     these, also for the first time
// Only what changed goes up. One after another: each must see the list the one before it wrote. It ends with 1 if one failed.
import { help } from '../../../../scripts/help.ts';
import { openIndex } from './db.ts';
import { PLACES_DIR } from './paths.ts';
import { tileToRelease } from './place/onDemandTiles.ts';
import { draftedMaps, uploadDraft } from './place/playerRelease.ts';
import { STORES } from './place/stores.ts';

help(import.meta.url);
const asked = process.argv.slice(2), slugs = asked.length ? asked : await draftedMaps(STORES.test), db = openIndex();
let failed = 0;
for (const slug of slugs) {
  const from = Date.now();
  const say = (what: string) => console.log(`${slug.padEnd(16)}  ${what}, ${Math.round((Date.now() - from) / 1000)} s`);
  try {
    const r = await uploadDraft(STORES.test, slug, ({ kind, tile }) => tileToRelease(db, kind, tile, PLACES_DIR));
    say(`v${r.version}: ${r.unchanged ? 'unchanged' : `${(r.bytes / 1e6).toFixed(1)} MB, ${r.tiles} tiles new or changed`}${r.missing ? `, ${r.missing} tiles that no source has` : ''}`);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err), same = why.startsWith('Players already have this build');
    if (!same) failed++;
    say(`${same ? '' : 'FAILED: '}${why}`);
  }
}
process.exit(failed ? 1 : 0);
