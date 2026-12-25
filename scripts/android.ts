// Builds the Android app's debug APK, on the checked-in Gradle wrapper.
//   pnpm android         offline: only what is packed, no server ("f-light offline", ID ....debug)
//   pnpm android:test    the Test store's maps (docs/CONTENT_RELEASES.md) and Boston's scenery
//                        packed ("f-light test", ID ....test); both can be installed at once
// Says first what it builds; the phone says the same in the tag at the top and in Android's App info.
// Boston's distant scenery comes from Geodata's built places (F_LIGHT_PLACES names another copy's); a
// tile in a format of before is built again there.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { currentVersion } from '../apps/web/version.ts';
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

const app = test ? 'f-light test' : 'f-light offline', version = currentVersion();
console.log(`Building ${app}, ${version}\n  maps: ${test ? `${TEST_STORE}, and Boston packed` : 'only what is packed'}`);

const tiles = new Map<string, Buffer>();
if (test) {
  const { tilesOf } = await import('../apps/tools/geodata/src/place/playerRelease.ts');
  const { getOrBakeWorldTile } = await import('../apps/tools/geodata/src/place/onDemandTiles.ts');
  const { LICENCE_KEY, LICENCE_TEXT } = await import('../apps/tools/geodata/src/place/osmLicence.ts');
  const { PLACES_DIR } = await import('../apps/tools/geodata/src/paths.ts');
  const { openIndex } = await import('../apps/tools/geodata/src/db.ts');
  const db = openIndex();
  const sizes = new Map<string, number>();
  for (const slug of PACKED) {
    const manifest = JSON.parse(readFileSync(join(root, 'apps/web/public/places', slug, 'place.json'), 'utf8')) as PlaceManifest;
    for (const name of await tilesOf(manifest, PLACES_DIR, true)) {
      const [, kind, z, x, y] = /^(\w+)\/(\d+)\/(\d+)\/(\d+)/.exec(name)!;
      const data = await getOrBakeWorldTile(db, kind as Parameters<typeof getOrBakeWorldTile>[1], { z: +z, x: +x, y: +y }, PLACES_DIR);
      if (!data) throw new Error(`${name} could not be built again: see above.`);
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
const task = ['assembleDebug', `-PflightBuild=${version.split('+')[1] ?? version}`, ...(test ? ['-PflightChannel=test'] : [])];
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
console.log(`${app}, ${version}\n${apk}: ${(statSync(apk).size / 1048576).toFixed(1)} MB`);
