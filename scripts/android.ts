// Builds the Android app's debug APK, on the checked-in Gradle wrapper. Three apps, which install side by side:
//   pnpm android         as players get it: only their own servers ("f-light simulator", ID ....debug). There is no
//                        public store yet: until then only what is packed
//   pnpm android:test    what is on the Test store (docs/CONTENT_RELEASES.md), and Boston's scenery packed; our test
//                        server's API (apps/server/README.md) ("f-light test")
//   pnpm android:dev     a snapshot of the code on this computer's own servers, over Wi-Fi ("f-light dev"): every
//                        airport in the world, places not published yet, the flight log. --server=http://... for
//                        another address than this computer's own on the network
// The dev and test apps are kept for phones to update from (apps/tools/app-updates), when nothing in them is uncommitted.
// Says first what it builds; the phone says the same in the tag at the top and in Android's App info.
// Boston's distant scenery comes from Geodata's built places (F_LIGHT_PLACES names another copy's); what
// is missing there, or in a format of before, is built first.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DEV_FEATURES } from '../apps/web/devFeatures.ts';
import { tileAreas } from '../apps/web/ownTiles.ts';
import { findJdk, isChannel, keepApp, PORT as UPDATES_PORT } from '../apps/tools/app-updates/src/kept.ts';
import { currentVersion } from '../apps/web/version.ts';
import { readVersion } from '../packages/core/src/version.ts';
import type { PlaceManifest } from '../apps/tools/geodata/src/place/manifest.ts';

const root = resolve(import.meta.dirname, '..');
/** Not dist: a preview may be served from there meanwhile. */
const dist = join(root, 'apps/web/dist-android');
const cwd = join(root, 'apps/web/android');
const channel = process.argv.includes('--dev') ? 'dev' : process.argv.includes('--test') ? 'test' : '', test = channel === 'test';
/** The maps whose distant scenery the test app packs. */
const PACKED = ['kbos'];
const TEST_STORE = 'https://maps-test.frank-orellana.com', TEST_API = 'https://api-test.frank-orellana.com';
/** The players' store: none yet (docs/CONTENT_RELEASES.md, Maps for players). */
const PUBLIC_STORE = '';
/** The game's dev server on this computer, as the other devices on the network see it. */
function local() {
  const given = process.argv.find((a) => a.startsWith('--server='))?.slice('--server='.length);
  if (given) return new URL(given).origin;
  const addresses = Object.entries(networkInterfaces()).filter(([name]) => !/vethernet|wsl|docker|virtual|vpn|tailscale/i.test(name))
    .flatMap(([, all]) => all ?? []).filter((a) => a.family === 'IPv4' && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address));
  if (!addresses.length) throw new Error('This computer is on no network: give its address with --server=http://...:5173');
  return `http://${addresses[0].address}:5173`;
}
const LOCAL = channel === 'dev' ? local() : '';

const env: NodeJS.ProcessEnv = { ...process.env };
Object.assign(env, {
  F_LIGHT_ANDROID_BUILD: channel,
  F_LIGHT_ANDROID_STORE: { dev: `${LOCAL}/places-dev`, test: TEST_STORE, '': PUBLIC_STORE }[channel],
  F_LIGHT_ANDROID_API: { dev: `${LOCAL}/api`, test: TEST_API, '': '' }[channel],
  F_LIGHT_ANDROID_UPDATES: channel === 'dev' ? `http://${new URL(LOCAL).hostname}:${UPDATES_PORT}` : '',
  // What the Test store has is all shown, released to players or not; and flights are recorded, for bug reports.
  F_LIGHT_DEV_FEATURES: { dev: Object.keys(DEV_FEATURES).join(), test: 'drafts,flight-log', '': '' }[channel],
});
const run = (command: string) => execFileSync(command, { cwd: root, env, stdio: 'inherit', shell: true });

const app = `f-light ${channel || 'simulator'}`, version = currentVersion(), { build, dirty } = readVersion(version);
console.log(`Building ${app}, ${version}\n  maps: ${test ? `${TEST_STORE}, and Boston packed` : env.F_LIGHT_ANDROID_STORE || 'only what is packed'}`);

const tiles = new Map<string, Buffer>();
if (test) {
  const { flightTiles } = await import('../apps/tools/geodata/src/place/flightTiles.ts');
  const { getOrBakeWorldTile } = await import('../apps/tools/geodata/src/place/onDemandTiles.ts');
  const { LICENCE_TEXT } = await import('../apps/tools/geodata/src/place/osmLicence.ts');
  const { PLACES_DIR } = await import('../apps/tools/geodata/src/paths.ts');
  const { openIndex } = await import('../apps/tools/geodata/src/db.ts');
  const db = openIndex(), tilesFrom = process.env.F_LIGHT_ANDROID_TILES; // another copy's, taken over first (app-updates)
  const sizes = new Map<string, number>(), missing: string[] = [];
  for (const slug of PACKED) {
    const manifest = JSON.parse(readFileSync(join(root, 'apps/web/public/places', slug, 'place.json'), 'utf8')) as PlaceManifest;
    // As a release to players, and the city's own 3D model with it.
    await Promise.all(flightTiles(manifest).map(async ({ kind, tile, name }) => {
      const newer = tilesFrom && join(tilesFrom, name), own = join(PLACES_DIR, 'tiles', name);
      if (newer && existsSync(newer)) {
        mkdirSync(dirname(own), { recursive: true });
        copyFileSync(newer, own);
      }
      const data = await getOrBakeWorldTile(db, kind, tile, PLACES_DIR);
      if (!data) return void missing.push(name);
      tiles.set(`tiles/${name}`, data);
      sizes.set(kind, (sizes.get(kind) ?? 0) + data.length);
    }));
  }
  if (missing.length) console.warn(`${missing.length} tiles are not there, or could not be built: ${missing.slice(0, 5).join(', ')}...`);
  console.log(`Packed scenery (${PACKED.join(', ')}): ${tiles.size} tiles; ` + [...sizes].map(([kind, n]) => `${kind} ${(n / 1048576).toFixed(1)} MB`).join(', '));
  env.F_LIGHT_PACKED_TILES = JSON.stringify(tileAreas([...tiles.keys()].map((name) => name.slice('tiles/'.length))));
  tiles.set('tiles/LICENCE.txt', Buffer.from(LICENCE_TEXT));
}

run('pnpm --filter @f-light/web exec vite build --mode android --outDir dist-android --logLevel warn');
for (const [name, data] of tiles) {
  const file = join(dist, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}
run('node scripts/places-bundle.ts --target android --dist apps/web/dist-android');
run('node apps/tools/asset-pipeline/brand/check.ts');
run('pnpm --filter @f-light/web exec cap sync android');

const cache = join(root, '.cache/android');
env.JAVA_HOME ||= findJdk(root);
const task = ['assembleDebug', ...(build ? [`-PflightBuild=${build}`] : []), ...(dirty ? ['-PflightDirty'] : []), ...(channel ? [`-PflightChannel=${channel}`] : [])];
if (process.platform === 'win32') {
  if (env.LOCALAPPDATA && !env.ANDROID_SDK_ROOT) env.ANDROID_HOME ??= join(env.LOCALAPPDATA, 'Android/Sdk');
  execFileSync('cmd.exe', ['/d', '/c', '.\\gradlew.bat', ...task], { cwd, env, stdio: 'inherit' });
} else {
  execFileSync('./gradlew', task, { cwd, env, stdio: 'inherit' });
}
const built = join(cwd, 'app/build/outputs/apk/debug/app-debug.apk');
const apk = channel ? join(cache, `f-light-${channel}.apk`) : built; // Gradle clears its own folder on the next build
if (channel) {
  mkdirSync(cache, { recursive: true });
  copyFileSync(built, apk);
  if (isChannel(channel)) console.log(keepApp(channel, apk, version) ? 'Phones can update to it.' : 'Not for phones to update to: it has changes not committed, or a newer one is kept.');
}
console.log(`${app}, ${version}\n${apk}: ${(statSync(apk).size / 1048576).toFixed(1)} MB`);
