// pnpm bench --screen: the game's real frames a second, as the screen shows them: in a visible full-screen window on the
// screen for tests (~/.f-light/test-screen; apps/desktop's policy.cjs, testScreen), the screens woken and kept on meanwhile.
// bench.ts's other runs time the work of a frame, which no screen's rate holds back.
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { drawWith, openGame, root, type GameOptions } from './game.ts';
import { line } from './table.ts';

const desktop = join(root, '..', 'desktop');
/** The empty page, then each scene, is counted this long, ms. */
const COUNT_MS = 4000;
/** A scene is whole, then waits this long before it is counted, ms. */
const SETTLE_MS = 2500;
/** Screens that were off take this long to be back, ms. */
const WAKE_MS = 5000;
/** The count of an empty page may differ this much from the screen's rate. Sleeping screens gave 56 for 60. */
const OFF = 0.03;

interface Screen { label: string; hz: number; mainHz: number; bounds: { x: number; y: number; width: number; height: number } }

/** The screen for tests, as Electron names it and with its refresh rate: a browser tells neither. */
function testScreen(): Screen {
  const electron = createRequire(join(desktop, 'package.json'))('electron') as unknown as string; // the program's path
  const out = execFileSync(electron, [join(desktop, 'screens.cjs')], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } }).trim();
  if (!out) throw new Error('No screen for tests: name one in ~/.f-light/test-screen (part of its name), or connect a second one.');
  return JSON.parse(out) as Screen;
}

/** Moves the mouse a pixel and back, which wakes the screens; then keeps them on until its input ends. */
const AWAKE = `$ProgressPreference = 'SilentlyContinue'
Add-Type -Namespace F -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,System.UIntPtr e); [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint s);'
[F.W]::mouse_event(1,1,0,0,[UIntPtr]::Zero); [F.W]::mouse_event(1,-1,0,0,[UIntPtr]::Zero)
[void][F.W]::SetThreadExecutionState([uint32]2147483651)
'awake'
[void][Console]::In.ReadLine()`;

/** The screens awake until the returned function is called, or this program ends. Only on Windows. */
async function keepAwake() {
  if (process.platform !== 'win32') return () => {};
  const child = spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(AWAKE, 'utf16le').toString('base64')], { stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise<void>((done, failed) => {
    child.stdout.once('data', () => done());
    child.once('error', failed);
    child.once('exit', (code) => failed(new Error(`The screens could not be woken (PowerShell ended with ${code})`)));
  });
  await new Promise((later) => setTimeout(later, WAKE_MS));
  return () => { child.stdin.end(); };
}

/** Runs in the page: its frames for `ms`. blank: a page with nothing of its own, where this draws something in each. */
function count({ ms, blank }: { ms: number; blank: boolean }) {
  const paint = blank ? document.body.appendChild(document.createElement('canvas')).getContext('2d') : null;
  if (paint) paint.canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  return new Promise<{ fps: number; median: number; p99: number; longest: number; drawn: string }>((done) => {
    const times: number[] = [];
    const frame = (now: number) => {
      times.push(now);
      if (paint) {
        paint.fillStyle = times.length % 2 ? '#222' : '#232323';
        paint.fillRect(0, 0, paint.canvas.width, paint.canvas.height);
      }
      if (now - times[0] < ms) return void requestAnimationFrame(frame);
      const between = times.slice(1).map((at, i) => at - times[i]).sort((a, b) => a - b);
      const at = (share: number) => between[Math.floor(share * (between.length - 1))];
      const canvas = document.querySelector('canvas')!; // the game's first is its view
      done({ fps: (times.length - 1) * 1000 / (now - times[0]), median: at(0.5), p99: at(0.99), longest: at(1), drawn: `${canvas.width}x${canvas.height}` });
    };
    requestAnimationFrame(frame);
  });
}

async function fullScreen(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
  await page.waitForTimeout(1500);
}

export async function measureScreen(url: string, presets: string[], options: Omit<GameOptions, 'preset' | 'size'>, only?: string[]) {
  const letSleep = await keepAwake();
  try {
    const screen = testScreen(), { x, y, width } = screen.bounds;
    // Chromium on Windows paces by the main screen's rate, whichever screen its window is on. The switch lifts that, but
    // on the slower screen itself frames then come unevenly: only for a screen faster than the main one.
    const faster = screen.hz > screen.mainHz ? ['--enable-features=UseCompositorClockVSyncInterval'] : [];
    const browser = await chromium.launch({
      headless: false,
      args: [...drawWith(false), ...faster, `--window-position=${x + 40},${y + 40}`, '--window-size=1200,800'],
    });
    try {
      for (const preset of presets) {
        const page = await (await browser.newContext({ viewport: null, locale: 'en-US' })).newPage();
        await fullScreen(page);
        const at = await page.evaluate(() => window.screenX);
        if (at < x - 16 || at >= x + width) throw new Error(`The window did not go to ${screen.label}: it is at ${at}, not from ${x} to ${x + width}.`);
        const { fps } = await page.evaluate(count, { ms: COUNT_MS, blank: true });
        if (Math.abs(fps - screen.hz) > screen.hz * OFF) {
          throw new Error(`An empty page gets ${fps.toFixed(1)} frames a second on ${screen.label}, which runs at ${screen.hz} Hz: nothing measured here would be the game's. Is the computer locked, a screen off, or the window covered?`);
        }
        const game = await openGame(browser, url, { ...options, preset, world: true }, page);
        const names = only ?? game.names;
        const wrong = names.filter((name) => !game.names.includes(name));
        if (wrong.length) throw new Error(`No scene ${wrong.join(', ')}; there are ${game.names.join(', ')}`);
        console.log(`\n${preset}, ${options.map}, ${options.aircraft}, full screen on ${screen.label}, ${screen.hz} Hz (empty page ${fps.toFixed(1)}): frames a second, and ms between frames`);
        console.log(line(['', 'fps', 'median', 'p99', 'longest', 'drawn']));
        for (const name of names) {
          await game.call('show', name);
          await page.waitForTimeout(SETTLE_MS);
          const r = await page.evaluate(count, { ms: COUNT_MS, blank: false });
          console.log(line([name, r.fps.toFixed(1), r.median.toFixed(1), r.p99.toFixed(1), r.longest.toFixed(1), r.drawn]));
        }
        await page.context().close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    letSleep();
  }
}
