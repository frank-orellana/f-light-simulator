// Makes the Windows downloads with electron-builder (docs/DECISIONS.md, Desktop packaging tool). Three apps, which install
// side by side, each with its own saved profile, as Android's are (scripts/android.ts; what they share: scripts/appBuild.ts):
//   pnpm desktop build   as players get it: only what is packed, no servers ("f-light simulator")
//   pnpm desktop build --test    what is on the Test store, and Boston's scenery packed; our test server's API ("f-light test")
//   pnpm desktop build --dev     a snapshot of the code on this computer's own servers, over the home network ("f-light dev");
//                        --server=http://... for another address than this computer's own
// Run on Windows. In apps/desktop/out/players, test or dev, which each build of that app replaces:
//   f-light-setup-<version>.exe      the installer (f-light-test-setup-..., f-light-dev-setup-...)
//   f-light-portable-<version>.exe   the game in one file, with nothing to install
//   win-unpacked/                    the app in both, which the smoke test flies (--no-smoke: without)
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
import { readVersion } from '../../packages/core/src/version.ts';
import { keepWindows } from '../tools/app-updates/src/kept.ts';
import { announce, appBuild, packedScenery, serversAt, writeScenery } from '../../scripts/appBuild.ts';
import { help } from '../../scripts/help.ts';
import { currentVersion } from '../web/version.ts';
import policy, { type Servers } from './policy.cjs';
import { buildWeb, checkPacked, node } from './web.ts';

help(import.meta.url);
if (process.platform !== 'win32') throw new Error('Build the Windows downloads on Windows.');
const app = appBuild(), { channel } = app, slug = channel ? `f-light-${channel}` : 'f-light';
const desktop = import.meta.dirname, out = join(desktop, 'out', channel || 'players'), stage = join(desktop, 'stage', channel || 'players');
/** The players' installer updates itself; the others are downloaded again. */
const feed = channel ? undefined : policy.updateFeed(process.env);
const built = currentVersion(), { release, build: number } = readVersion(built);
announce(app, 'Windows', built);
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
const appId = `com.flightsimulator.flight${channel && `.${channel}`}`;
writeFileSync(join(stage, 'package.json'), JSON.stringify({
  // The product name is also the profile's folder in the user's app data.
  name: slug, productName: app.name, appId, version: release, main: 'main.cjs',
  description: 'RC and cockpit flight simulator', author: 'f-light simulator',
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
};
const unpacked = join(out, 'win-unpacked');
// electron-builder changes the config it is given: each run gets its own.
const pack = (own: Configuration = {}, prepackaged?: string) => build({
  projectDir: stage, prepackaged, targets: Platform.WINDOWS.createTarget(prepackaged ? 'nsis' : 'dir'), config: structuredClone({ ...config, ...own }),
});
await pack();
checkPacked(unpacked);
await Promise.all([
  // Keep the per-user installer. installer.nsh adds the Install and advanced options page.
  pack({ nsis: { oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, include: join(desktop, 'installer.nsh'), artifactName: `${slug}-setup-\${version}.\${ext}` } }, unpacked),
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
const size = (file: string) => `${file}: ${(statSync(file).size / 1e6).toFixed(1)} MB`;
console.log(`${app.name} for Windows, ${built}\nInstaller: ${size(setup)}\nPortable:  ${size(portable)}`);
