// Builds the Android app's debug APK, on the checked-in Gradle wrapper. Three apps, which install side by side:
//   pnpm android         as players get it: only their own servers ("Cadet Flight", ID ....debug). There is no
//                        public store yet: until then only what is packed
//   pnpm android --test    what is on the Test store (docs/CONTENT_RELEASES.md), and Boston's scenery packed; our test
//                        server's API (apps/server/README.md) ("Cadet Flight test")
//   pnpm android --dev     a snapshot of the code on this computer's own servers, over Wi-Fi ("Cadet Flight dev"): every
//                        airport in the world, places not published yet, the flight log. --server=http://... for
//                        another address than this computer's own on the network
// The dev and test apps are kept for phones to update from (apps/tools/app-updates), when nothing in them is uncommitted.
// Says first what it builds; the phone says the same in the tag at the top and in Android's App info.
// What it shares with the Windows apps, as their servers and Boston's scenery: appBuild.ts.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findJdk, isChannel, keepApp, PORT as UPDATES_PORT } from '../apps/tools/app-updates/src/kept.ts';
import { currentVersion } from '../apps/web/version.ts';
import { readVersion } from '../packages/core/src/version.ts';
import { help } from './help.ts';
import { announce, appBuild, packedScenery, writeScenery } from './appBuild.ts';

help(import.meta.url);
const root = resolve(import.meta.dirname, '..');
/** Not dist: a preview may be served from there meanwhile. */
const dist = join(root, 'apps/web/dist-android');
const cwd = join(root, 'apps/web/android');
const app = appBuild(), { channel } = app;
const version = currentVersion(), { build, dirty } = readVersion(version);
announce(app, 'Android', version);

const scenery = await packedScenery(channel);
const env: NodeJS.ProcessEnv = {
  ...process.env,
  F_LIGHT_APP_BUILD: channel, F_LIGHT_APP_STORE: app.store, F_LIGHT_APP_API: app.api,
  F_LIGHT_APP_UPDATES: channel === 'dev' ? `http://${new URL(app.computers[0]).hostname}:${UPDATES_PORT}` : '',
  // The dev app looks which of several answers (web/src/platform/devServer.ts).
  F_LIGHT_APP_ADDRESSES: app.computers.length > 1 ? app.computers.map((url) => new URL(url).hostname).join() : '',
  F_LIGHT_DEV_FEATURES: app.features, F_LIGHT_PACKED_TILES: scenery.areas,
};
const run = (command: string) => execFileSync(command, { cwd: root, env, stdio: 'inherit', shell: true });

run('pnpm --filter @f-light/web exec vite build --mode android --outDir dist-android --logLevel warn');
writeScenery(scenery.files, dist);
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
const apk = channel ? join(cache, `cadet-flight-${channel}.apk`) : built; // Gradle clears its own folder on the next build
if (channel) {
  mkdirSync(cache, { recursive: true });
  copyFileSync(built, apk);
  if (isChannel(channel)) console.log(keepApp(channel, apk, version) ? 'Phones can update to it.' : 'Not for phones to update to: it has changes not committed, or a newer one is kept.');
}
console.log(`${app.name}, ${version}\n${apk}: ${(statSync(apk).size / 1048576).toFixed(1)} MB`);
for (const said of scenery.left) console.warn(said);
