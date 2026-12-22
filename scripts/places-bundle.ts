// The places one build packs (DECISIONS.md, Maps and content, "Places bundled per build").
//   node scripts/places-bundle.ts --target android                     checks apps/web/public/places
//   node scripts/places-bundle.ts --target android --dist apps/web/dist   also trims a build's places/
// Lists the target's places and their size against its budget (core placeBundles.ts), and fails on
// a problem. With --dist it removes from <dist>/places the folders of places the target leaves out
// and writes the target's own index.json there, so the package carries only its places; the rest
// stay downloadable from the remote index.
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { BUILD_TARGETS } from '../packages/core/src/place.ts';
import { bundledIndex, bundlePlan, isBuildTarget, placeFolder } from '../packages/core/src/placeBundles.ts';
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
const plan = bundlePlan(index, target);
const mb = (b: number) => (b / 1024 / 1024).toFixed(1);
console.log(`${target}: ${plan.places.length} places, ${mb(plan.bytes)} of ${mb(plan.budget)} MB`
  + (plan.places.length ? ` (${plan.places.map((p) => p.slug).join(', ')})` : ''));
if (plan.left.length) console.log(`  online only in this build: ${plan.left.map((p) => p.slug).join(', ')}`);
if (plan.problems.length) {
  for (const p of plan.problems) console.error(`  ${p}`);
  process.exit(1);
}
if (dist) {
  const builtPlaces = realpathSync(placesDir);
  if (builtPlaces === realpathSync(sourcePlaces)) throw new Error('--dist must point to a build, not the source places');
  const removals = plan.left.map((p) => join(builtPlaces, placeFolder(p))).filter(existsSync);
  for (const folder of removals) {
    if (dirname(realpathSync(folder)) !== builtPlaces) throw new Error('Place folder is outside the build: ' + folder);
  }
  for (const folder of removals) rmSync(folder, { recursive: true, force: true });
  writeFileSync(indexPath, JSON.stringify(bundledIndex(index, target), null, 2) + '\n');
}
