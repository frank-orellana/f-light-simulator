// Builds the Android app's debug APK, on the checked-in Gradle wrapper.
//   pnpm android         offline: only what is packed, no server ("f-light offline", ID ....debug)
//   pnpm android:test    the Test store's maps (docs/CONTENT_RELEASES.md) and Boston's scenery
//                        packed ("f-light test", ID ....test); both can be installed at once
// Boston's distant scenery comes from Geodata's built places: F_LIGHT_PLACES names another copy's.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { PlaceManifest } from '../apps/tools/geodata/src/place/manifest.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'apps/web/dist');
const cwd = join(root, 'apps/web/android');
const test = process.argv.includes('--test');
/** The maps whose distant scenery the test app packs. */
const PACKED = ['kbos'];
const TEST_STORE = 'https://maps-test.frank-orellana.com';

const env: NodeJS.ProcessEnv = { ...process.env };
const run = (command: string) => execFileSync(command, { cwd: root, env, stdio: 'inherit', shell: true });

const tiles = new Map<string, Buffer>();
if (test) {
  const { tilesOf } = await import('../apps/tools/geodata/src/place/playerRelease.ts');
  const { keptWorldTile } = await import('../apps/tools/geodata/src/place/onDemandTiles.ts');
  const { LICENCE_KEY, LICENCE_TEXT } = await import('../apps/tools/geodata/src/place/osmLicence.ts');
  const { PLACES_DIR } = await import('../apps/tools/geodata/src/paths.ts');
  const sizes = new Map<string, number>();
  for (const slug of PACKED) {
    const manifest = JSON.parse(readFileSync(join(root, 'apps/web/public/places', slug, 'place.json'), 'utf8')) as PlaceManifest;
    for (const name of await tilesOf(manifest, PLACES_DIR, true)) {
      const kind = name.split('/')[0] as Parameters<typeof keptWorldTile>[0];
      const data = keptWorldTile(kind, join(PLACES_DIR, 'tiles', name));
      if (!data) continue; // in a format of before, which the game does not read
      tiles.set(`tiles/${name}`, data);
      sizes.set(kind, (sizes.get(kind) ?? 0) + data.length);
    }
  }
  if (!sizes.has('city')) throw new Error(`No built scenery of Boston in ${PLACES_DIR}: set F_LIGHT_PLACES to a copy's apps/tools/geodata/data/places that has it.`);
  console.log(`Packed scenery (${PACKED.join(', ')}): ${tiles.size} tiles; ` + [...sizes].map(([kind, n]) => `${kind} ${(n / 1048576).toFixed(1)} MB`).join(', '));
  env.F_LIGHT_ANDROID_STORE = TEST_STORE;
  env.F_LIGHT_PACKED_TILES = [...new Set([...tiles.keys()].map((name) => name.split('/').slice(1, 3).join('/')))].join();
  tiles.set(LICENCE_KEY, Buffer.from(LICENCE_TEXT));
}

run('pnpm --filter @f-light/web exec vite build --mode android --logLevel warn');
for (const [name, data] of tiles) {
  const file = join(dist, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}
run('node scripts/places-bundle.ts --target android --dist apps/web/dist');
run('node apps/tools/asset-pipeline/brand/check.ts');
run('pnpm --filter @f-light/web exec cap sync android');

const cache = join(root, '.cache/android');
if (!env.JAVA_HOME && existsSync(cache)) {
  const jdk = readdirSync(cache).find(name => name.startsWith('jdk-21') && existsSync(join(cache, name, 'bin/java.exe')));
  if (jdk) env.JAVA_HOME = join(cache, jdk);
}
const task = ['assembleDebug', ...(test ? ['-PflightChannel=test'] : [])];
if (process.platform === 'win32') {
  if (env.LOCALAPPDATA && !env.ANDROID_SDK_ROOT) env.ANDROID_HOME ??= join(env.LOCALAPPDATA, 'Android/Sdk');
  execFileSync('cmd.exe', ['/d', '/c', '.\\gradlew.bat', ...task], { cwd, env, stdio: 'inherit' });
} else {
  execFileSync('./gradlew', task, { cwd, env, stdio: 'inherit' });
}
const built = join(cwd, 'app/build/outputs/apk/debug/app-debug.apk');
const apk = test ? join(cache, 'f-light-test.apk') : built; // Gradle clears its own folder on the next build
if (test) {
  mkdirSync(cache, { recursive: true });
  copyFileSync(built, apk);
}
console.log(`${apk}: ${(statSync(apk).size / 1048576).toFixed(1)} MB`);
