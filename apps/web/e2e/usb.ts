// pnpm bench --on SERIAL: the benchmark's page (src/dev/benchRunner.ts) on a phone, a tablet or a Quest on
// USB, with no one touching it. It takes the device's lock, opens a tab in its browser (or, with --app, the
// page of the dev app, at the screen's full speed: scripts/devices.mjs, fast), presses Start, waits until the
// results are in, then closes its tab and puts back what it changed.
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, type Page } from 'playwright';
import { readResults, thisCopy, type From } from './perfStore.ts';

const devicesScript = fileURLToPath(new URL('../../../scripts/devices.mjs', import.meta.url));
const devices = (...args: string[]) => execFileSync(process.execPath, [devicesScript, ...args], { encoding: 'utf8' });
/** A preset with its layers takes a slow phone about ten minutes; the page itself gives up on one that hangs. */
const LONGEST_MS = 60 * 60_000;

export interface UsbRun { id: string; serial: string; url: string; presets: string[]; query: Record<string, string>; from: From; app: boolean }

/** The serials adb sees, ready to use. */
export function usbDevices(): string[] {
  try {
    return execFileSync('adb', ['devices'], { encoding: 'utf8' }).split('\n').slice(1).map((one) => one.trim().split(/\s+/)).filter(([, state]) => state === 'device').map(([serial]) => serial);
  } catch { return []; } // no adb: only the station's laptops
}

/** Holds the device while `use` runs; one this copy held before stays held. */
export async function withDevice<T>(serial: string, use: () => Promise<T>, why = 'pnpm bench'): Promise<T> {
  const held = devices('status').split('\n').some((one) => one.startsWith(serial) && /held by (\S+?),? /.exec(one)?.[1] === thisCopy().copy);
  if (!held) devices('lock', serial, '--why', why, '--for', '3h');
  try {
    return await use();
  } finally {
    if (!held) devices('unlock', serial);
  }
}

export const adbOf = (serial: string) => (...args: string[]) => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Where the browser of a tab of browserTab's answers. */
const endpoints = new WeakMap<Page, string>();

/** What went wrong, a line each: none when every preset was measured. */
export async function runOnUsb(run: UsbRun, say: (text: string) => void): Promise<string[]> {
  const adb = adbOf(run.serial);
  const undo: (() => unknown)[] = [];
  try {
    const search = new URLSearchParams({ bench: 'all', runs: 'full', presets: run.presets.join(','), ...run.query });
    let page = run.app ? await appPage(run, undo) : await browserTab(run, adb, undo);
    // Its results carry this run's name and note. Done in the page, so it works for older builds too (--against).
    await page.addInitScript(({ id, from }) => {
      const send = window.fetch.bind(window);
      window.fetch = (to, init) => {
        if (!/(^|\/)dev-perf$/.test(String(to)) || typeof init?.body !== 'string') return send(to, init);
        const data = JSON.parse(init.body);
        return send(to, { ...init, body: JSON.stringify({ ...data, session: `${data.session} ${id}`, from }) });
      };
    }, { id: run.id, from: run.from });
    await page.goto(`${run.url}?${search}`);
    await page.waitForFunction(() => !!document.querySelector('input')?.value, undefined, { timeout: 5000 }).catch(() => { /* a device never seen has no name yet */ });
    await page.waitForTimeout(1000); // it asks if the map is there
    const start = page.locator('button').last();
    if (!await start.count()) return [await page.locator('body').innerText()];
    // On a phone on its side the card is taller than the screen, and in older builds (--against) it does not scroll.
    await start.evaluate((el) => { el.parentElement!.style.justifyContent = 'flex-end'; });
    page = await press(page, run.app ? undefined : adb, undo);
    say('measuring');
    await page.waitForFunction(() => !document.querySelector('button'), undefined, { timeout: LONGEST_MS, polling: 2000 });
    const mine = readResults<{ session?: string; preset: string; error?: string }>().filter((one) => one.session?.endsWith(` ${run.id}`));
    say('done');
    return run.presets.flatMap((preset) => {
      const one = mine.find((result) => result.preset === preset);
      return !one ? [`${preset}: no result came back`] : one.error ? [`${preset}: ${one.error}`] : [];
    });
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  } finally {
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(`${run.serial}: ${String(err)}`); }
  }
}

/**
 * Start, with a finger on a phone and nobody attached to its tab: to Playwright's tabs Chrome says it is in full screen and keeps
 * its bars (focus emulation, which Playwright turns on for each), and the Blackview drew 27 % fewer pixels. The tab, attached again.
 */
async function press(page: Page, adb: ((...args: string[]) => string) | undefined, undo: (() => unknown)[]): Promise<Page> {
  const start = page.locator('button').last(), devtools = endpoints.get(page);
  // Chrome's own bar, in the screen's pixels: the page begins below it.
  const [, left, top] = /:id\/toolbar"[^>]*bounds="\[(\d+),\d+\]\[\d+,(\d+)\]"/.exec(adb && devtools ? adb('exec-out', 'uiautomator', 'dump', '/dev/tty') : '') ?? [];
  const box = top ? await start.boundingBox() : null;
  if (!box) { // the app, or a headset
    await start.click();
    return page;
  }
  const url = page.url(), scale = await page.evaluate(() => devicePixelRatio);
  await page.context().browser()!.close(); // only lets go of it
  const at = (corner: string, from: number, size: number) => String(Math.round(Number(corner) + (from + size / 2) * scale));
  adb!('shell', 'input', 'tap', at(left, box.x, box.width), at(top, box.y, box.height));
  await new Promise((done) => setTimeout(done, 3000));
  const browser = await chromium.connectOverCDP(devtools!, { timeout: 15_000 });
  undo.push(() => browser.close());
  const again = browser.contexts()[0].pages().find((one) => one.url() === url);
  if (!again) throw new Error('the tab is gone');
  const missed = again.locator('button').last();
  if (await missed.isVisible()) await missed.click();
  return again;
}

/** The dev app's page with `run.url` in it, at the screen's full speed (scripts/devices.mjs, fast). */
export async function appPage(run: Pick<UsbRun, 'serial' | 'url'>, undo: (() => unknown)[]): Promise<Page> {
  // Not `devices()`: this process serves the page, and cannot answer the phone while it waits for a command.
  const { stdout: said } = await promisify(execFile)(process.execPath, [devicesScript, 'fast', run.serial, run.url], { timeout: 120_000 });
  const endpoint = /connectOverCDP\('([^']+)'\)/.exec(said)?.[1];
  if (!endpoint) throw new Error(said);
  const browser = await chromium.connectOverCDP(endpoint, { timeout: 15_000 });
  undo.push(() => browser.close()); // only lets go of it: unlocking closes the app
  return browser.contexts()[0].pages()[0];
}

/** A tab of its own in the device's browser (on a phone, the Chrome of this package), which reaches `run.url` over the cable; `undo` closes it. */
export async function browserTab(run: Pick<UsbRun, 'url'>, adb: (...args: string[]) => string, undo: (() => unknown)[], app = 'com.android.chrome'): Promise<Page> {
  const quest = /Quest/.test(adb('shell', 'getprop', 'ro.product.model'));
  if (quest) { // draws with nobody wearing it (docs/TOOLS.md)
    const before = adb('shell', 'settings', 'get', 'global', 'stay_on_while_plugged_in');
    undo.push(() => adb('shell', 'settings', 'put', 'global', 'stay_on_while_plugged_in', before === 'null' ? '0' : before));
    adb('shell', 'svc', 'power', 'stayon', 'true');
  }
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  if (quest) {
    undo.push(() => adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.prox_open'));
    adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.prox_close');
  }
  if (/mDreamingLockscreen=true|isKeyguardShowing=true/.test(adb('shell', 'dumpsys', 'window'))) throw new Error('at its lock screen: ask Frank to unlock it');
  const sockets = () => [...new Set(adb('shell', 'cat', '/proc/net/unix').match(/(?<=@)chrome_devtools_remote(_\d+)?/g))];
  // On a phone not with `monkey`: it turns auto-rotate back on, and the lock had turned the screen to landscape.
  if (!quest) adb('shell', 'am', 'start', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-p', app);
  else if (!sockets().length) adb('shell', 'monkey', '-p', 'com.oculus.browser', '-c', 'android.intent.category.LAUNCHER', '1');
  const port = `tcp:${new URL(run.url).port}`;
  if (!adb('reverse', '--list').includes(` ${port} ${port}`)) { // else `pnpm devices` linked it, and it stays
    adb('reverse', '--no-rebind', port, port);
    undo.push(() => adb('reverse', '--remove', port));
  }
  /** The first Chrome started has the plain name and another one its process id after it: which is `app`, only its answer says. */
  const find = async () => {
    for (const socket of sockets()) {
      const forward = adb('forward', 'tcp:0', `localabstract:${socket}`);
      const version = await fetch(`http://127.0.0.1:${forward}/json/version`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json() as Promise<Record<string, string>>, () => undefined);
      if (version && (quest || version['Android-Package'] === app)) return forward;
      adb('forward', '--remove', `tcp:${forward}`);
    }
    return undefined;
  };
  // A browser that has just started has no socket, then hangs up for some seconds.
  let forward: string | undefined;
  for (let i = 0; i < 20 && !(forward = await find()); i++) await new Promise((done) => setTimeout(done, 1000));
  if (!forward) throw new Error(`${quest ? 'the browser' : app} does not answer: is it installed, and past its first-run screen?`);
  undo.push(() => adb('forward', '--remove', `tcp:${forward}`));
  const devtools = `http://127.0.0.1:${forward}`;
  // A run whose device dropped off USB could not close its tab, and open it slows this one. The device is ours, so none of these is in use.
  const tabs = await fetch(`${devtools}/json/list`).then((r) => r.json() as Promise<{ id: string; url: string }[]>);
  for (const { id, url } of tabs) if (/[?&]bench=/.test(url)) await fetch(`${devtools}/json/close/${id}`);
  const browser = await chromium.connectOverCDP(devtools, { timeout: 15_000 });
  undo.push(() => browser.close()); // only lets go of it
  const context = browser.contexts()[0];
  // Without a tab Chrome shows its list of them, and one opened from here would stay hidden behind it: Android opens the first.
  const first = !quest && !context.pages().length ? context.waitForEvent('page', { timeout: 15_000 }) : undefined;
  if (first) adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', 'about:blank', '-p', app);
  const page = await (first ?? context.newPage());
  const { targetInfo } = await (await context.newCDPSession(page)).send('Target.getTargetInfo');
  undo.push(() => fetch(`${devtools}/json/close/${targetInfo.targetId}`)); // not by this connection, which press() ends
  endpoints.set(page, devtools);
  await page.bringToFront();
  return page;
}
