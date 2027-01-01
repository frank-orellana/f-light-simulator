// pnpm devices starts DEVICE: the game started a few times on one device with nobody touching it, cold, and what each
// start took: Fly to the flight (the loading screen gone), its first seconds' frames, console and graphics errors.
//
//   pnpm devices starts s21|kpad|quest|blackview|SERIAL|IP:PORT [--map ID] [--aircraft ID] [--preset low|medium|high]
//       [--runs 3] [--seconds 20] [--menu 10] [--build BUILD]... [--vr menu|flight] [--lost] [--warm] [--app]
//
// --build    what to start: here (the default: this copy, built now), a commit, branch or tag (built now), the folder of
//            another copy of the repo (built now) or of a built game, or the address of a served one. Several are started
//            in turns (A B, B A, ...), so the device's heat falls on all; then --runs is 4 unless said.
// --seconds  of the flight that fps and long frames are counted over; --menu: this long in the menu before Fly.
// --vr       on a Quest: menu enters VR by the choice after Fly (also timed: Fly to the world in the headset), flight
//            from the flight on the screen. Its browser is started anew before each start. --lost: also counts the
//            pictures that lose their depth (docs/PERFORMANCE.md).
// --warm     keeps the browser's cache and compiled shaders; without it each start is a first one.
// --app      in our dev app, at the screen's full speed (the S21: its Chrome draws 60 a second).
//
// It locks the device for the run and unlocks it after, also when a start fails; joins it over Wi-Fi where it was
// there before; closes the tabs of ours before each start and after the last; and puts back the browser's profile of
// the game and the link of its port 5173 (a headset asks the wearer about VR once for each address: this one has).
// A run that was stopped puts nothing back: run it again, which does, then pnpm devices unlock SERIAL.
// Prints a line a start and a table; all of it goes to ~/.f-light/starts/. Building is heavy for this computer:
// pnpm job run NAME --heavy -- pnpm devices starts ... waits for it to be cool and free.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright';
import { preview } from 'vite';
import { defaultProfile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import { help } from '../../../scripts/help.ts';
import { DEVICE_NAMES, devicesOf, graphicsError, inTurns, isWifi, pickDevice, seenFrom, table, timesOf, type Seen, type Start, type Vr } from '../../../scripts/startsStats.ts';
import { openPlaces } from '../placesProxy.ts';
import { build, buildRef, made, noScenery, PLAYED } from './builds.ts';
import { root } from './game.ts';
import { recordStart, watchDepth } from './startsPage.ts';
import { adbOf, appPage, browserTab, withDevice } from './usb.ts';

help(import.meta.url);

const { values: args, positionals: [device] } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    map: { type: 'string' }, aircraft: { type: 'string' }, preset: { type: 'string', default: 'high' }, runs: { type: 'string' },
    seconds: { type: 'string', default: '20' }, menu: { type: 'string', default: '10' }, build: { type: 'string', multiple: true, default: ['here'] },
    vr: { type: 'string' }, lost: { type: 'boolean' }, warm: { type: 'boolean' }, app: { type: 'boolean' },
  },
});
/** The address the device opens for what this computer serves: the one its headset's browser allows VR for. */
const AT_DEVICE = 'tcp:5173';
const KEPT = join(homedir(), '.f-light', 'starts');
const vr = args.vr as Vr | undefined;
const seconds = Number(args.seconds), runs = Number(args.runs ?? (args.build.length > 1 ? 4 : 3));

const adbDevices = () => devicesOf(execFileSync('adb', ['devices', '-l'], { encoding: 'utf8' }));

/** The name to drive it by (over Wi-Fi where it is joined so, docs/TOOLS.md "Devices") and the one to lock (by cable). */
function find(name: string): { serial: string; lock: string } {
  const file = join(KEPT, 'wifi.json');
  const known: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const short = DEVICE_NAMES.includes(name.toLowerCase());
  const address = isWifi(name) ? name : known[name.toLowerCase()];
  if (address && !adbDevices().some((d) => d.serial === address && d.state === 'device')) {
    try { console.log(execFileSync('adb', ['connect', address], { encoding: 'utf8', timeout: 20_000 }).trim()); } catch { /* away */ }
  }
  const listed = adbDevices(), found = pickDevice(name, listed);
  if (!found) throw new Error(`No ${name} ready in adb devices. Names: ${DEVICE_NAMES.join(', ')}, a serial or IP:PORT.`);
  // The same device under its other name: one of a model here.
  const model = listed.find((d) => d.serial === found)!.model;
  const both = listed.filter((d) => d.state === 'device' && d.model === model).map((d) => d.serial);
  const wifi = both.find(isWifi);
  // Kept, to join it there again after the adb server or the device starts anew.
  const alias = DEVICE_NAMES.find((one) => pickDevice(one, listed) === found);
  if (alias && wifi) {
    mkdirSync(KEPT, { recursive: true });
    writeFileSync(file, JSON.stringify({ ...known, [alias]: wifi }));
  }
  return { serial: short ? wifi ?? found : found, lock: both.find((one) => !isWifi(one)) ?? found };
}

interface Built { label: string; /** As the device opens it. */ url: string; /** Served from this computer on it. */ port?: number; /** The script its page starts with, to tell that the device got this build. */ entry?: string }
const servers: Awaited<ReturnType<typeof preview>>[] = [];

async function serve(spec: string, label: string): Promise<Built> {
  if (/^https?:\/\//.test(spec)) {
    const url = new URL(spec);
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return { label, url: spec };
    return { label, url: spec, port: Number(url.port || 80) };
  }
  const folder = resolve(process.env.INIT_CWD ?? '.', spec), how = { env: PLAYED };
  const outDir = spec === 'here' ? build(root, 'starts', how)
    : existsSync(join(folder, 'index.html')) ? folder
    : existsSync(join(folder, 'apps/web/package.json')) ? build(join(folder, 'apps/web'), basename(folder), how)
    : buildRef(spec, how);
  const server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { port: 4360, host: '127.0.0.1', proxy: openPlaces() } });
  servers.push(server);
  const url = server.resolvedUrls!.local[0];
  const entry = /src="\.?(\/?assets\/[^"]+\.js)"/.exec(readFileSync(join(outDir, 'index.html'), 'utf8'))?.[1];
  return { label, url, port: Number(new URL(url).port), entry };
}

type Done = Start & { seen?: Seen };

/**
 * What a run changes on a device, as it was: kept on disk until it is back, so a run that was stopped (which undoes
 * nothing) is undone by the next one. profile: of the game in the browser, null: it had none.
 */
interface Left { link?: string; profile?: string | null }
const leftFile = (device: string) => join(KEPT, `left-${device.replaceAll(/[:.]/g, '-')}.json`);
const leftOn = (device: string): Left => (existsSync(leftFile(device)) ? JSON.parse(readFileSync(leftFile(device), 'utf8')) : {});
function leave(device: string, change: Partial<Left>) {
  const left = { ...leftOn(device), ...change };
  mkdirSync(KEPT, { recursive: true });
  if (Object.values(left).some((value) => value !== undefined)) writeFileSync(leftFile(device), JSON.stringify(left));
  else rmSync(leftFile(device), { force: true });
}

async function start({ serial, lock }: ReturnType<typeof find>, built: Built): Promise<Done> {
  const adb = adbOf(serial), undo: (() => unknown)[] = [], errors = new Set<string>();
  let page: Page | undefined, favicon = '', seen: Seen | undefined, step = 'opening the tab';
  try {
    if (vr) execFileSync(process.execPath, [fileURLToPath(new URL('../../../scripts/devices.mjs', import.meta.url)), 'browser', serial], { stdio: 'ignore' });
    let address = built.url;
    if (args.app) page = await appPage({ serial, url: address }, undo);
    else {
      // Linked before the tab is made, which then leaves the link alone; pointed at the build after.
      if (built.port) {
        const was = leftOn(lock).link ?? new RegExp(` ${AT_DEVICE} (tcp:\\d+)`).exec(adb('reverse', '--list'))?.[1] ?? '';
        leave(lock, { link: was });
        adb('reverse', AT_DEVICE, AT_DEVICE);
        undo.push(() => {
          if (was) adb('reverse', AT_DEVICE, was);
          else adb('reverse', '--remove', AT_DEVICE);
          leave(lock, { link: undefined });
        });
      }
      page = await browserTab({ url: 'http://localhost:5173' }, adb, undo);
      if (built.port) {
        adb('reverse', AT_DEVICE, `tcp:${built.port}`);
        // The browser keeps its connections through a changed link, and would be served the build before this one.
        for (const server of servers) (server.httpServer as Server).closeAllConnections();
        const at = new URL(built.url);
        address = `http://localhost:5173${at.pathname}${at.search}`;
      }
    }
    const origin = new URL(address).origin;
    // Tabs of earlier runs of ours, which slow this one.
    for (const other of page.context().pages()) if (other !== page && /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(other.url())) await other.close();
    page.setDefaultTimeout(120_000);
    page.on('console', (m) => { if (m.type() === 'error' || graphicsError(m.text())) errors.add(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => errors.add(String(e).slice(0, 200)));
    if (args.lost) await page.addInitScript(watchDepth);
    await page.addInitScript(recordStart);
    favicon = `${origin}/favicon.svg`;
    step = 'opening the game';
    await page.goto(favicon);
    if (!args.warm) {
      const devtools = await page.context().newCDPSession(page);
      await devtools.send('Network.clearBrowserCache');
      await devtools.send('Storage.clearDataForOrigin', { origin, storageTypes: 'cache_storage,shader_cache,service_workers' });
    }
    const usual = defaultProfile();
    const own = await page.evaluate(() => localStorage.getItem('f-light.profile')), left = leftOn(lock);
    if (left.profile === undefined) leave(lock, { profile: own });
    await page.evaluate((text) => localStorage.setItem('f-light.profile', text), JSON.stringify({
      ...usual, updatedAt: 1, showWelcome: false, telemetry: false, soundVolume: 0, vrGuideSeen: true,
      flight: { ...usual.flight, mode: 'freeflight', map: args.map ?? usual.flight.map, aircraft: args.aircraft ?? usual.flight.aircraft },
      graphics: { ...withPreset(usual.graphics, args.preset as GraphicsPreset, false), autoPreset: false },
    }));
    await page.goto(address, { waitUntil: 'commit' });
    step = 'waiting for the menu';
    await page.locator('.stage .drag').waitFor({ state: 'attached' });
    const { entry } = built;
    if (entry && !await page.evaluate((name) => [...document.scripts].some((one) => one.src.endsWith(name)), entry)) throw new Error('the device was served another build');
    await page.waitForTimeout(Number(args.menu) * 1000);
    step = 'starting the flight';
    await page.locator('button.fly').filter({ visible: true }).last().click();
    const choice = page.locator('.card.immersive'), flat = page.locator('.cards .card').last();
    let since = '';
    if (vr) {
      await choice.waitFor();
      since = adb('shell', 'date', '+%s');
      if (vr === 'menu') await choice.click();
      else {
        await flat.click();
        await page.waitForFunction('globalThis.__start.marks.flight', undefined, { polling: 200 });
        await page.waitForTimeout(3000);
        await page.locator('.vr-enter').click();
      }
      await page.waitForFunction('globalThis.__start.xr.length', undefined, { polling: 100, timeout: 60_000 });
    } else {
      await page.waitForFunction('document.querySelector(".card.immersive") || globalThis.__start.marks.flight', undefined, { polling: 200 });
      if (await choice.isVisible()) await flat.click(); // a headset's
    }
    step = 'waiting for the flight';
    await page.waitForFunction('globalThis.__start.marks.flight', undefined, { polling: 200 });
    step = 'in the flight';
    await page.waitForTimeout(seconds * 1000 + 500);
    if (await page.locator('.graphics-error').isVisible()) throw new Error('The 3D view could not be drawn.');
    seen = await page.evaluate('globalThis.__start') as Seen;
    for (const error of seen.errors) errors.add(error.slice(0, 200));
    if (seenFrom(seen, vr) === undefined) throw new Error('The flight was never drawn.');
    // A probe that saw nothing would pass for a run that lost none.
    if (args.lost && !seen.whole && !seen.lost.length) throw new Error('--lost: no picture was looked at');
    let stale: number | undefined;
    if (vr) {
      const said = adb('logcat', '-d', '-v', 'epoch', '-s', 'VrApi', '-T', `${since}.000`);
      stale = [...said.matchAll(/Stale=(\d+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
      await page.evaluate('globalThis.__session?.end()');
      await page.waitForTimeout(3000);
    }
    return { build: built.label, times: timesOf(seen, seconds, vr), stale, lost: args.lost ? seen.lost.length : undefined, errors: [...errors], seen };
  } catch (err) {
    return { build: built.label, errors: [...errors], failed: `${step}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`, seen };
  } finally {
    const { profile } = leftOn(lock);
    if (page && profile !== undefined) {
      await page.goto(favicon)
        .then(() => page!.evaluate((was) => (was === null ? localStorage.removeItem('f-light.profile') : localStorage.setItem('f-light.profile', was)), profile))
        .then(() => leave(lock, { profile: undefined }))
        .catch(() => console.warn(`${serial}: the game's profile in its browser was not put back; the next run does`));
    }
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(`${serial}: ${String(err).split('\n')[0]}`); }
  }
}

let failed = false;
try {
  if (!device) throw new Error('pnpm devices starts DEVICE (--help)');
  if (vr && vr !== 'menu' && vr !== 'flight') throw new Error('--vr menu or --vr flight');
  if (args.lost && !vr) throw new Error('--lost counts the headset\'s pictures: with --vr');
  if (!(seconds > 0) || !(runs > 0)) throw new Error('--seconds and --runs: a number over 0');
  const found = find(device), { serial, lock } = found;
  const missing = args.map && await noScenery(args.map);
  if (missing) throw new Error(missing);
  const builds: Built[] = [];
  for (const [i, spec] of args.build.entries()) {
    const name = /^https?:/.test(spec) ? new URL(spec).host : spec === 'here' ? spec : basename(spec);
    builds.push(await serve(spec, args.build.slice(0, i).includes(spec) ? `${name} (${i + 1})` : name));
  }
  const starts: Done[] = [], order = inTurns(builds, runs);
  await withDevice(lock, async () => {
    for (const [i, built] of order.entries()) {
      const one = await start(found, built);
      starts.push(one);
      const t = one.times;
      console.log(`${i + 1}/${order.length} ${built.label}: ${t && !one.failed ? `${t.scene === undefined ? '' : `scene ${t.scene} s, `}flight ${t.flight ?? '-'} s, ${t.fps} fps, ${t.over50} over 50 ms${one.lost === undefined ? '' : `, ${one.lost} lost`}` : `FAILED ${one.failed}`}`);
      if (one.failed && starts.at(-2)?.failed) {
        console.log('Two starts in a row failed: no more.');
        break;
      }
    }
  }, 'pnpm devices starts');
  mkdirSync(KEPT, { recursive: true });
  const file = join(KEPT, `${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}-${device.replaceAll(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ device, serial, args, starts }));
  console.log(`\n${device} (${serial}), ${args.map ?? 'the usual map'}, ${args.preset}, ${args.warm ? 'warm' : 'cold'}${vr ? `, VR from the ${vr}` : ''}, first ${seconds} s of the flight`);
  console.log(table(starts, builds.map((b) => b.label), { vr, lost: args.lost }).join('\n'));
  const errors = [...new Set(starts.flatMap((s) => s.errors))];
  for (const error of errors.slice(0, 5)) console.log(`error: ${error}`);
  if (errors.length > 5) console.log(`and ${errors.length - 5} more`);
  console.log(`All of it: ${file}`);
  failed = starts.some((s) => s.failed);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  failed = true;
} finally {
  for (const server of servers) await server.close();
  for (const outDir of made) rmSync(outDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
