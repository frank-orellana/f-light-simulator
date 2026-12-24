// Batch rebuild & optional sync for built places in data/places/:
//   pnpm --filter geodata rebuild-places --outdated --world --sync
//   pnpm --filter geodata rebuild-places --world --clean
//   pnpm --filter geodata rebuild-places --world --force-world-trees   the world tree tiles anew too
//   pnpm --filter geodata rebuild-places --sync-only
// Every built place, airports by code and the others (fields, nature) by slug. --sync copies again
// only what the app already bundles (apps/web/public/places): putting a place there is the Release
// step's choice, as in the UI's batch.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './paths.ts';
import { BUILDER_VERSION } from './place/manifest.ts';
import { syncPlaceToWeb } from './place/sync.ts';
import { ensureSettings } from './placesApi.ts';
import { loadBuiltPlaces } from './poi.ts';

const args = process.argv.slice(2);
const onlyOutdated = args.includes('--outdated');
const withWorld = args.includes('--world');
const forceWorldTrees = args.includes('--force-world-trees');
const noFeatures = args.includes('--no-features');
const noCache = args.includes('--no-cache');
const clean = args.includes('--clean');
const doSync = args.includes('--sync') || args.includes('--sync-only');
const syncOnly = args.includes('--sync-only');

function runBuild(slug: string): Promise<number> {
  return new Promise((resolve) => {
    const cliArgs = [path.join(ROOT, 'src', 'buildPlace.ts'), slug];
    if (withWorld) cliArgs.push('--world');
    if (forceWorldTrees) cliArgs.push('--force-world-trees');
    if (noFeatures) cliArgs.push('--no-features');
    if (noCache) cliArgs.push('--no-cache');
    if (clean) cliArgs.push('--clean');
    const child = spawn(process.execPath, cliArgs, { cwd: ROOT, stdio: 'inherit' });
    child.on('close', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

const places = await loadBuiltPlaces();
if (!places.length) {
  console.log('No built places found in data/places/.');
  process.exit(0);
}

const targets = syncOnly
  ? places.filter((p) => p.shippable && p.syncState === 'stale')
  : places.filter((p) => !onlyOutdated || p.needsRebuild);

console.log(
  `Builder v${BUILDER_VERSION}: ${places.length} built place(s), `
  + `${targets.length} selected (${syncOnly ? 'sync-only' : onlyOutdated ? 'outdated' : 'all'}).`,
);

let failed = 0, synced = 0;
for (const [idx, place] of targets.entries()) {
  if (!syncOnly) {
    console.log(`\n=== [${idx + 1}/${targets.length}] ${place.icao ?? place.slug} (${place.slug}) ===`);
    ensureSettings(place.slug, place); // a place built before it had settings: from its place.json
    const code = await runBuild(place.slug);
    if (code !== 0) {
      console.error(`Failed to build ${place.slug} (exit ${code})`);
      failed++;
      continue;
    }
  }
  if (doSync && place.syncState !== 'unshipped') {
    try {
      const r = syncPlaceToWeb(place.slug);
      console.log(`Synced ${r.slug} v${r.version} (${(r.bytes / 1e6).toFixed(2)} MB, ${r.files} files) → apps/web/public/places/`);
      synced++;
    } catch (e) {
      console.warn(`Skipped sync for ${place.slug}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

console.log(`\nDone: ${targets.length - failed}/${targets.length} succeeded${doSync ? `, ${synced} synced` : ''}.`);
if (failed) process.exit(1);
