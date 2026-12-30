// The places one build packs (DECISIONS.md, Maps and content, "Places bundled per build").
//   node scripts/places-bundle.ts --target android                     checks apps/web/public/places
//   node scripts/places-bundle.ts --target android --dist apps/web/dist-android   also trims a build's places/
// Lists the target's places and their size against its budget (core placeBundles.ts), and fails on
// a problem. With --dist it removes from <dist>/places the folders and pictures of places the target leaves out
// and writes the target's own index.json there, so the package carries only its places; the rest
// stay downloadable from the remote index.
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { BUILD_TARGETS } from '../packages/core/src/place.ts';
import { deliveryPlan, releasedContent } from '../apps/tools/delivery.ts';
import { prunePreviews } from '../apps/tools/geodata/src/place/previews.ts';
import { payloadPath } from '../packages/core/src/delivery.ts';
import { isBuildTarget, placeFolder } from '../packages/core/src/placeBundles.ts';
import type { PlaceIndex } from '../packages/core/src/place.ts';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
if (args.includes('--help')) {
  console.log(`Usage: node scripts/places-bundle.ts --target <${BUILD_TARGETS.join('|')}> [--dist <built app folder>]`);
  process.exit(0);
}
const target = flag('target');
if (!isBuildTarget(target)) {
  console.error(`--target: one of ${BUILD_TARGETS.join(', ')}`);
  process.exit(2);
}
const root = resolve(import.meta.dirname, '..');
const dist = flag('dist');
const sourcePlaces = join(root, 'apps/web/public/places');
if (args.includes('--dist') && (!dist || dist.startsWith('--'))) throw new Error('--dist needs a built app folder');
const placesDir = dist ? resolve(dist, 'places') : sourcePlaces;
const indexPath = join(placesDir, 'index.json');
if (!existsSync(indexPath)) {
  console.error(`no places index at ${indexPath}`);
  process.exit(1);
}
const index = JSON.parse(readFileSync(indexPath, 'utf8')) as PlaceIndex;
const source = releasedContent(root, index);
const { plan, selected, delivery } = deliveryPlan(index, source, target);
const places = index.places.filter(p => selected.has(`place:${p.slug}`));
const left = index.places.filter(p => !places.includes(p));
const isModel = (p: { key: string }) => p.key.startsWith('asset:');
const bundled = delivery.files.filter(p => p.bundled), inferred = plan.inferred.filter(p => !isModel(p)), models = bundled.filter(isModel);
console.log('Bundled content: ' + bundled.filter(p => !isModel(p)).map(p => p.key).join(', '));
if (inferred.length) console.log('Required by dependencies: ' + inferred.map(p => p.key).join(', '));
console.log(`Models its maps and races use: ${models.length}, ${(models.reduce((n, p) => n + p.bytes, 0) / 1024).toFixed(0)} KB`
  + (models.length ? ` (${models.map(p => p.key.slice('asset:'.length)).join(', ')})` : ''));
const mb = (b: number) => (b / 1024 / 1024).toFixed(1);
console.log(`${target}: ${places.length} places, ${mb(plan.bytes)} of ${mb(plan.budget)} MB`
  + (places.length ? ` (${places.map((p) => p.slug).join(', ')})` : ''));
if (left.length) console.log(`  online only in this build: ${left.map((p) => p.slug).join(', ')}`);
if (plan.problems.length) {
  for (const p of plan.problems) console.error(`  ${p}`);
  process.exit(1);
}
if (dist) {
  // Refuse a mismatched or stale build before removing any place files.
  const actual = JSON.parse(readFileSync(join(dist, 'content/index.json'), 'utf8'));
  if (JSON.stringify(actual) !== JSON.stringify(delivery)) throw new Error('Rebuild the game for ' + target);
  for (const file of delivery.files) {
    const path = payloadPath(file);
    const body = existsSync(join(dist, path)) ? readFileSync(join(dist, path), 'utf8') : undefined;
    if (body !== (file.bundled ? source.files.get(path) : undefined)) throw new Error('Wrong payload: ' + file.key);
  }
  const builtPlaces = realpathSync(placesDir);
  if (builtPlaces === realpathSync(sourcePlaces)) throw new Error('--dist must point to a build, not the source places');
  const removals = left.map((p) => join(builtPlaces, placeFolder(p))).filter(existsSync);
  for (const folder of removals) {
    if (dirname(realpathSync(folder)) !== builtPlaces) throw new Error('Place folder is outside the build: ' + folder);
  }
  for (const folder of removals) rmSync(folder, { recursive: true, force: true });
  prunePreviews(builtPlaces, { ...index, places });
  writeFileSync(indexPath, JSON.stringify({ ...index, places }, null, 2) + '\n');
}
