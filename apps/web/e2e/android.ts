// Run on one authorized device. Never clear the player's data or target another app.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const serial = process.argv[2];
if (!serial) throw new Error('Pass one serial from adb devices.');
const id = 'com.flightsimulator.flight.debug';
const adb = (...args: string[]) => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8' }).trim();
const start = () => adb('shell', 'am', 'start', '-W', '-n', id + '/com.flightsimulator.flight.MainActivity');
const sdk = Number(adb('shell', 'getprop', 'ro.build.version.sdk'));
if (!(sdk >= 30)) throw new Error('The APK needs Android 11 or newer. Use the web game on older devices.');
const model = adb('shell', 'getprop', 'ro.product.model');
const began = Date.now();
adb('shell', 'am', 'force-stop', id);
start();
const waitForActivity = async (foreground: boolean) => {
  for (let n = 0; n < 30; n++) {
    const active = adb('shell', 'dumpsys', 'activity', 'activities').split('\n')
      .some(line => /(?:topResumedActivity|mResumedActivity)/.test(line) && line.includes(id + '/'));
    if (active === foreground) return;
    await delay(400);
  }
  throw new Error('Unexpected Android foreground state: expected ' + foreground);
};
await waitForActivity(true);
const pid = adb('shell', 'pidof', '-s', id);
const port = adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid);
try {
  const endpoint = 'http://127.0.0.1:' + port;
  for (let n = 0; n < 60; n++) {
    const pages = await fetch(endpoint + '/json/list').then(r => r.json()).catch(() => []);
    if (pages.some((target: { url: string }) => target.url.startsWith('https://localhost/'))) break;
    if (n === 59) throw new Error(model + ': WebView failed to load the bundled page in 30 s');
    await delay(500);
  }
  const browser = await chromium.connectOverCDP(endpoint, { timeout: 45000 });
  try {
    const page = browser.contexts()[0].pages()[0];
    page.setDefaultTimeout(120000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const welcome = page.locator('button.continue');
    const modes = page.locator('.modes button').filter({ hasText: /Free flight|Vuelo libre/i });
    const fly = page.locator('button.fly').last();
    await welcome.or(modes).or(fly).first().waitFor();
    console.log(model, 'menu after', Date.now() - began, 'ms');
    if (await welcome.isVisible()) await welcome.click();
    if (await modes.isVisible()) await modes.click();
    // Exercise a touchscreen press in the app's WebView, also on returning visits.
    await fly.click({ trial: true });
    const box = await fly.boundingBox();
    if (!box) throw new Error('Fly button has no bounds');
    const cdp = await page.context().newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await fly.waitFor({ state: 'detached' });
    await page.locator('canvas').first().waitFor();
    const loaded = Date.now() - began;
    await delay(5000);
    const gl = await page.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      return context && !context.isContextLost() && context.drawingBufferWidth > 0 && context.getParameter(context.VERSION);
    });
    if (!gl) throw new Error('No usable WebGL context');
    if (await page.locator('.graphics-error').isVisible()) throw new Error('Graphics failure');
    console.log(model, 'flight after', loaded, 'ms', gl);
    await waitForActivity(true);
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await page.locator('.start').waitFor({ timeout: 15000 });
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    await waitForActivity(false);
    await delay(1500);
    start();
    await waitForActivity(true);
    await page.waitForFunction(() => !document.hidden);
    await page.locator('.start').waitFor();
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(model, 'Back and resume passed');
  } finally {
    await browser.close();
  }
} finally {
  adb('forward', '--remove', 'tcp:' + port);
}
