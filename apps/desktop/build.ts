// Makes the desktop downloads with electron-builder (docs/DECISIONS.md, Desktop packaging tool), for the system it runs on. On
// Windows three apps, which install side by side, each with its own saved profile, as Android's are (scripts/android.ts; what
// they share: scripts/appBuild.ts); on Linux the players' alone:
//   pnpm desktop build   as players get it: only what is packed, no servers ("Cadet Flight Simulator")
//   pnpm desktop build --test    what is on the Test store, and Boston's scenery packed; our test server's API ("Cadet Flight test")
//   pnpm desktop build --dev     a snapshot of the code on this computer's own servers, over the home network ("Cadet Flight dev");
//                        --server=http://... for another address than this computer's own
// In apps/desktop/out/players, test or dev, which each build of that app replaces:
//   cadet-flight-setup-<version>.exe      the installer (cadet-flight-test-setup-..., cadet-flight-dev-setup-...)
//   cadet-flight-portable-<version>.exe   the game in one file, with nothing to install
//   win-unpacked/                         the app in both, which the smoke test flies (--no-smoke: without)
// On Linux, the players' app only: cadet-flight-<version>.AppImage, the game in one file, which the smoke test flies. It does not update itself yet.
// The dev and test apps are kept to download from this computer (apps/tools/app-updates), when nothing in them is uncommitted.
// Auto-update: with FLIGHT_UPDATE_URL set (an https folder, policy.cjs updateFeed), the installed app checks
// that feed's latest.yml at each launch (update.cjs) and the build lists the files to upload there;
// without it, the installed app does not update itself. The files are unsigned until the
// signing account exists (todo/platforms.md, Packaging).
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import electronModule from 'electron';
import { build, Platform, type Configuration } from 'electron-builder';
import { build as bundle } from 'esbuild';
import { GAME_NAME, GAME_SHORT } from '../../packages/core/src/gameName.ts';
import { readVersion } from '../../packages/core/src/version.ts';
import { keepWindows } from '../tools/app-updates/src/kept.ts';
import { announce, appBuild, packedScenery, serversAt, writeScenery } from '../../scripts/appBuild.ts';
import { help } from '../../scripts/help.ts';
import { currentVersion } from '../web/version.ts';
import policy, { type Servers } from './policy.cjs';
import { buildWeb, checkPacked, node } from './web.ts';

help(import.meta.url);
const linux = process.platform === 'linux', system = linux ? 'Linux' : 'Windows';
if (!linux && process.platform !== 'win32') throw new Error('Build the desktop downloads on Windows or Linux.');
const app = appBuild(), { channel } = app, slug = channel ? `cadet-flight-${channel}` : 'cadet-flight';
if (linux && channel) throw new Error(`The ${channel} app is for Windows only so far.`);
const desktop = import.meta.dirname, out = join(desktop, 'out', channel || 'players'), stage = join(desktop, 'stage', channel || 'players');
/** The players' installer updates itself; the others are downloaded again. */
const feed = channel || linux ? undefined : policy.updateFeed(process.env);
const built = currentVersion(), { release, build: number } = readVersion(built);
announce(app, system, built);
try {
  for (const folder of [out, stage]) rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
} catch (cause) {
  throw new Error(`${out} is in use: close the game that was opened from there.`, { cause });
}

// The app as installed: the main process files, the built game and a package.json naming them.
// No dependencies, so nothing from node_modules goes in.
mkdirSync(stage, { recursive: true });
const scenery = await packedScenery(channel);
await buildWeb('offline', join(stage, 'dist'), {
  F_LIGHT_APP_BUILD: channel, F_LIGHT_DEV_FEATURES: app.features, F_LIGHT_PACKED_TILES: scenery.areas,
  // Always the app's own origin, which sends them on (servers.ts).
  F_LIGHT_APP_STORE: app.store && 'places-dev', F_LIGHT_APP_API: app.api && '/api', F_LIGHT_APP_UPDATES: '',
});
writeScenery(scenery.files, join(stage, 'dist'));
node('apps/tools/asset-pipeline/brand/check.ts');
for (const file of ['main.cjs', 'policy.cjs', 'preload.cjs']) cpSync(join(desktop, file), join(stage, file));
// Each with what it imports in one file, so the app still needs no node_modules.
const files = [...(channel ? ['servers'] : []), 'signIn', 'update'];
await bundle({
  entryPoints: files.map((file) => ({ in: join(desktop, file === 'update' ? 'update.cjs' : `${file}.ts`), out: file })),
  outdir: stage, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], logLevel: 'warning',
});
if (channel) writeFileSync(join(stage, 'servers.json'), JSON.stringify({ look: channel === 'dev', servers: channel === 'dev' ? app.computers.map(serversAt) : [{ api: app.api, places: app.store }] } satisfies Servers));
const appId = `com.cadetflight.simulator${channel && `.${channel}`}`;
writeFileSync(join(stage, 'package.json'), JSON.stringify({
  // The product name is also the profile's folder in the user's app data.
  name: slug, productName: app.name, appId, version: release, main: 'main.cjs',
  description: 'RC and cockpit flight simulator', author: GAME_NAME,
  // Linux: whose window it is, for the icon in the taskbar.
  ...(linux && { desktopName: `${slug}.desktop` }),
}, null, 2));

const config: Configuration = {
  appId,
  productName: app.name,
  executableName: slug,
  // The files' version in Windows' Properties: 0.2.0.2326, the last part the build number.
  buildVersion: `${release}.${number ?? 0}`,
  directories: { output: out },
  // The pinned Electron already installed, not a download. Outside Electron, its package's export is its executable's path.
  electronDist: dirname(electronModule as unknown as string),
  electronVersion: (JSON.parse(readFileSync(join(desktop, 'node_modules/electron/package.json'), 'utf8')) as { version: string }).version,
  files: ['*.cjs', '*.json', 'dist/**'],
  // main.cjs serves the game's files from resources/app/dist.
  asar: false,
  npmRebuild: false,
  nodeGypRebuild: false,
  // The feed goes into resources/app-update.yml; electron-builder only writes the files, never uploads.
  publish: feed ? [{ provider: 'generic', url: feed }] : null,
  win: { target: ['dir'], icon: join(desktop, 'icon.ico') },
  linux: { target: ['dir'], icon: join(desktop, '../web/public/icon-512.png'), category: 'Game', syncDesktopName: true, artifactName: `${slug}-\${version}.\${ext}` },
  // The newer AppImage start, which needs no libfuse2 (today's Ubuntu has none) and keeps the page's sandbox wherever the system allows one.
  toolsets: { appimage: '1.0.3' },
};
const unpacked = join(out, linux ? 'linux-unpacked' : 'win-unpacked');
// electron-builder changes the config it is given: each run gets its own.
const pack = (own: Configuration = {}, prepackaged?: string) => build({
  projectDir: stage, prepackaged, targets: Platform[linux ? 'LINUX' : 'WINDOWS'].createTarget(!prepackaged ? 'dir' : linux ? 'AppImage' : 'nsis'), config: structuredClone({ ...config, ...own }),
});
await pack();
checkPacked(unpacked);
const size = (file: string) => `${file}: ${(statSync(file).size / 1e6).toFixed(1)} MB`;
if (linux) {
  await pack({}, unpacked);
  rmSync(stage, { recursive: true });
  const appImage = join(out, `${slug}-${release}.AppImage`);
  if (!existsSync(appImage)) throw new Error('Not made: ' + appImage);
  if (!process.argv.includes('--no-smoke')) node('apps/desktop/smoke.ts', appImage);
  console.log(`${app.name} for Linux, ${built}\nAppImage: ${size(appImage)}`);
  for (const said of scenery.left) console.warn(said);
  process.exit();
}
await Promise.all([
  // Keep the per-user installer. installer.nsh adds the Install and advanced options page.
  pack({ nsis: { shortcutName: channel ? app.name : GAME_SHORT, oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, include: join(desktop, 'installer.nsh'), artifactName: `${slug}-setup-\${version}.\${ext}` } }, unpacked),
  // Not electron-builder's portable target, which unpacks again on every start (portable.nsi).
  pack({
    publish: null, directories: { output: join(stage, 'portable') },
    nsis: { script: join(desktop, 'portable.nsi'), artifactName: `${slug}-portable-\${version}.\${ext}` },
  }, unpacked),
]);
renameSync(join(stage, 'portable', `${slug}-portable-${release}.exe`), join(out, `${slug}-portable-${release}.exe`));
rmSync(stage, { recursive: true, maxRetries: 5 });

const setup = join(out, `${slug}-setup-${release}.exe`), portable = join(out, `${slug}-portable-${release}.exe`);
for (const file of [setup, portable]) if (!existsSync(file)) throw new Error('Not made: ' + file);
if (feed) {
  // What the feed folder needs for this version: latest.yml names the installer and its blockmap.
  const files = ['latest.yml', basename(setup), basename(setup) + '.blockmap'].map((file) => join(out, file));
  for (const file of files) if (!existsSync(file)) throw new Error('Missing feed file: ' + file);
  console.log('Upload to', feed + ':', files.join(', '));
} else if (!channel) console.log('No FLIGHT_UPDATE_URL: the installed app does not update itself.');
if (!process.argv.includes('--no-smoke')) node('apps/desktop/smoke.ts', join(unpacked, `${slug}.exe`), ...(channel ? [`--${channel}`] : []));
if (channel) console.log(keepWindows(channel, setup, portable, built) ? 'Other computers can download it: App updates.' : 'Not kept to download: it has changes not committed, or a newer one is kept.');
console.log(`${app.name} for Windows, ${built}\nInstaller: ${size(setup)}\nPortable:  ${size(portable)}`);
for (const said of scenery.left) console.warn(said);
