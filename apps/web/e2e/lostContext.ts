// Takes the graphics context from the game and gives it back, as a phone that slept or a driver that restarted does,
// with a picture and what the scene holds before and after each time:
//   pnpm lost-context                     over Marshfield, twice
//   pnpm lost-context --map kbos --times 3
//   pnpm lost-context --crash             Chrome's GPU process crashes instead: a real loss
//   pnpm lost-context --on SERIAL --map kbos --sleep   in a flight on a USB phone; then its screen goes off for a minute
//   (--home instead: a minute behind the home screen, for a phone with a PIN, which --sleep leaves locked)
// Options: --eye x,y,z and --look x,y,z (where from, where to; not with --on), --preset, --aircraft, --out folder.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { defaultProfile } from '@f-light/core/profile';
import type { Page } from 'playwright';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, openGame, perf, phoneView } from './game.ts';
import { countGraphics, type Graphics } from './screens.ts';
import { adbOf, browserTab, withDevice } from './usb.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    map: { type: 'string', default: 'marshfield' }, times: { type: 'string', default: '2' },
    eye: { type: 'string', default: '-300,150,-500' }, look: { type: 'string', default: '200,0,400' },
    preset: { type: 'string', default: 'high' }, aircraft: { type: 'string', default: 'tourer' },
    out: { type: 'string', default: join(perf, 'lost-context') },
    crash: { type: 'boolean', default: false }, on: { type: 'string' }, sleep: { type: 'boolean', default: false },
    home: { type: 'boolean', default: false },
  },
});
const point = (text: string) => text.split(',').map(Number);
const AWAY_MS = 1000, BACK_MS = 30_000, ASLEEP_MS = 60_000, REFUSED_MS = 180_000;
/** On a phone, the scenery again from a dev server over the cable. */
const PHONE_MS = 180_000;
mkdirSync(args.out, { recursive: true });

/** The console's errors and warnings and the files not found since the last call, printed. */
function listen(page: Page) {
  const said = new Map<string, number>();
  const count = (text: string) => { said.set(text, (said.get(text) ?? 0) + 1); };
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !message.text().includes('Failed to load resource')) count(message.text().slice(0, 200)); });
  page.on('response', (response) => { if (response.status() >= 400) count(`${response.status()} ${response.url()}`); });
  return () => {
    for (const [text, times] of said) console.log(`  ${times} x ${text}`);
    said.clear();
  };
}

/** What the player's Reload does then: Chrome refuses a page that lost it twice in a short time. */
async function reloaded(page: Page) {
  const from = Date.now(), after = () => `${Math.round((Date.now() - from) / 1000)} s`;
  let tries = 0;
  while (Date.now() - from < REFUSED_MS) {
    tries++;
    await page.reload();
    const drawn = await page.waitForFunction(() => {
      const it = (globalThis as unknown as { __graphics(): Graphics }).__graphics();
      return it.made > 0 && !it.lost;
    }, undefined, { timeout: 15_000 }).catch(() => null);
    if (drawn) return `  reloaded ${tries} x: it draws again after ${after()}`;
  }
  return `  reloaded ${tries} x: still no graphics after ${after()}`;
}

async function onComputer(url: string) {
  const browser = await launch();
  try {
    const tab = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 720 } });
    await tab.addInitScript(countGraphics);
    const tell = listen(tab);
    const { page, call } = await openGame(browser, url, {
      aircraft: args.aircraft, preset: args.preset, season: 'summer', map: args.map, world: true,
    }, tab);
    const devtools = await page.context().newCDPSession(page);
    await page.addStyleTag({ content: '#app > :not(canvas):not(.graphics-error) { visibility: hidden !important }' });
    const picture = async (name: string) => {
      await call('show', { eye: point(args.eye), look: point(args.look) });
      const file = resolve(args.out, `${args.map}-${name}.png`);
      await page.screenshot({ path: file });
      await devtools.send('HeapProfiler.collectGarbage'); // what is kept, not what is still lying about
      const held = await page.evaluate(() => {
        const scene = (globalThis as any).__bench.scene();
        const { buffers, textures } = (globalThis as unknown as { __graphics(): Graphics }).__graphics();
        return {
          meshes: scene.meshes.length, geometries: scene.geometries.length, textures: scene.getEngine().getLoadedTexturesCache().length,
          gpuBuffers: buffers, gpuTextures: textures,
          heapMB: Math.round((performance as any).memory.usedJSHeapSize / 2 ** 20),
        };
      });
      console.log(name, JSON.stringify(held), file);
      tell();
    };
    await picture('before');
    for (let time = 1; time <= Number(args.times); time++) {
      const name = `after-${args.crash ? 'crash-' : ''}${time}`;
      await page.evaluate(() => { (globalThis as any).__lost = (globalThis as any).__bench.scene(); });
      const from = Date.now();
      if (args.crash) await (await browser.newBrowserCDPSession()).send('Browser.crashGpuProcess').catch((err) => console.log(`  ${String(err)}`));
      else {
        await page.evaluate((away) => {
          const gl = document.querySelector<HTMLCanvasElement>('#app > canvas')!.getContext('webgl2')!, taker = gl.getExtension('WEBGL_lose_context')!;
          taker.loseContext();
          setTimeout(() => taker.restoreContext(), away);
        }, AWAY_MS);
        await page.waitForTimeout(AWAY_MS + 500);
      }
      const back = await page.waitForFunction(() => {
        try {
          return (globalThis as any).__bench.scene() !== (globalThis as any).__lost;
        } catch { return false; } // no renderer yet
      }, undefined, { timeout: BACK_MS }).catch(() => null);
      if (!back) {
        const file = resolve(args.out, `${args.map}-${name}-gone.png`);
        await page.screenshot({ path: file });
        console.log(`${name}: not given back in ${BACK_MS / 1000} s; told to reload: ${await page.locator('.graphics-error').count() > 0}`, file);
        tell();
        console.log(await reloaded(page));
        return;
      }
      console.log(`${name}: a new view after ${((Date.now() - from) / 1000).toFixed(1)} s`);
      await page.evaluate(() => { delete (globalThis as any).__lost; }); // it would keep the old scene
      await picture(name);
    }
  } finally {
    await browser.close();
  }
}

async function onPhone(url: string, serial: string) {
  const adb = adbOf(serial), undo: (() => unknown)[] = [];
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms)); // the page's own timers may sleep
  try {
    const page = await browserTab({ url }, adb, undo);
    page.setDefaultTimeout(PHONE_MS);
    await page.waitForFunction(() => innerWidth > innerHeight, undefined, { timeout: 10_000 }).catch(() => {}); // the lock has just turned it: phoneView tells if not
    await phoneView(page, { width: 1280, height: 720, deviceScaleFactor: 1, mobile: true });
    const tell = listen(page);
    await page.addInitScript(countGraphics);
    // A profile for this run only: what the browser keeps for this address stays as it is.
    await page.addInitScript((text) => {
      let mine = text;
      const { getItem, setItem } = Storage.prototype;
      Storage.prototype.getItem = function (key) { return key === 'f-light.profile' ? mine : getItem.call(this, key); };
      Storage.prototype.setItem = function (key, value) { if (key === 'f-light.profile') mine = value; else setItem.call(this, key, value); };
    }, JSON.stringify({ ...defaultProfile(), updatedAt: 1, showWelcome: false, telemetry: false, flight: { ...defaultProfile().flight, aircraft: args.aircraft, mode: 'freeflight', map: args.map } }));
    const picture = async (name: string) => {
      const file = resolve(args.out, `${serial}-${args.map}-${name}.png`);
      await page.screenshot({ path: file });
      console.log(name, JSON.stringify(await page.evaluate(() => (globalThis as unknown as { __graphics(): Graphics }).__graphics())), file);
      tell();
    };
    /** Seconds till the game draws and nothing covers it, for half a second on end. */
    const flying = async () => {
      const from = Date.now();
      let since = 0;
      while (Date.now() - from < PHONE_MS) {
        const ok = await page.evaluate(() => !(globalThis as unknown as { __graphics(): Graphics }).__graphics().lost && !document.querySelector('.race-loading, .graphics-error'));
        if (!ok) since = 0;
        else if (!since) since = Date.now();
        else if (Date.now() - since >= 500) return ((since - from) / 1000).toFixed(1);
        await pause(100);
      }
      return `more than ${PHONE_MS / 1000}`;
    };
    await page.goto(url);
    await page.locator('button.fly').first().dispatchEvent('click'); // phoneView's scale misleads a click by its place
    await page.locator('button.fly').first().waitFor({ state: 'detached' });
    console.log(`flying after ${await flying()} s`);
    await pause(5000);
    await picture('before');
    for (let time = 1; time <= Number(args.times); time++) {
      await page.evaluate((away) => (globalThis as unknown as { __takeGraphics(away: number): void }).__takeGraphics(away), AWAY_MS);
      await pause(AWAY_MS);
      console.log(`after-${time}: flying ${await flying()} s after it was given back`);
      await pause(3000);
      await picture(`after-${time}`);
    }
    if (args.home) {
      adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
      await pause(ASLEEP_MS);
      adb('shell', 'am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-p', 'com.android.chrome');
      console.log(`back from the home screen: flying after ${await flying()} s`);
      await pause(3000);
      await picture('after-home');
    }
    if (args.sleep) {
      adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
      await pause(ASLEEP_MS);
      adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
      await pause(2000);
      if (/mDreamingLockscreen=true|isKeyguardShowing=true/.test(adb('shell', 'dumpsys', 'window'))) {
        console.log('asleep for a minute: now at its lock screen, which only its owner opens');
        return;
      }
      console.log(`awake: flying after ${await flying()} s`);
      await pause(3000);
      await picture('after-sleep');
    }
  } finally {
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(`${serial}: ${String(err)}`); }
  }
}

const server = await devServer();
try {
  const { on } = args;
  if (on) await withDevice(on, () => onPhone(server.url, on), 'pnpm lost-context');
  else await onComputer(server.url);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await server.close();
}
process.exit();
