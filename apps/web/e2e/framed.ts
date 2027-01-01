// The game in a frame of another site's page, as itch.io shows it (docs/PLATFORMS.md, "Inside other sites' pages"): a copy of the
// built game at one address, and a page at another with a frame round it. Flies in it, and says what the browser lets it do there.
//   pnpm smoke framed                        (builds first: pnpm --filter @f-light/web build; needs a Playwright Chromium)
//   --browser firefox|webkit, --headed       (as the smoke test: smoke.ts)
// Fails when the game does not fly in a frame: one that is allowed everything, one that is allowed nothing, and one whose browser
// refuses it saves and controllers. The rest it only tells. Nothing leaves this computer.
import { createServer, type Server } from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type BrowserContext, type Frame, type Page } from 'playwright';
import { help } from '../../../scripts/help.ts';
import { readHeadersFile } from '../securityHeaders.ts';
import { checkFlight, checkPicture, flyFromWelcome } from './freeFlight.ts';
import { drawWith } from './game.ts';

help(import.meta.url);

const TIMEOUT_MS = 60_000, STEP_MS = 180_000;
const ENGINES = { chromium, firefox, webkit };
const args = process.argv.slice(2), at = args.indexOf('--browser'), engine = (at < 0 ? 'chromium' : args[at + 1]) as keyof typeof ENGINES;
if (!Object.hasOwn(ENGINES, engine)) throw new Error(`unknown --browser ${engine}: use chromium, firefox or webkit`);
const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (!existsSync(join(dist, 'index.html'))) throw new Error('No built game: pnpm --filter @f-light/web build');

const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((file) => statSync(join(dist, file)).isFile()), sizes = files.map((file) => statSync(join(dist, file)).size);
const MB = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
console.log(`The copy: ${files.length} files of 1,000 that itch.io takes, ${MB(sizes.reduce((a, b) => a + b))} of 500, the largest ${MB(Math.max(...sizes))} of 200, the longest name ${Math.max(...files.map((f) => f.length))} letters of 240.`);

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
/** Where the copy is on the other site: in a folder, so a path from the root of the site finds nothing. */
const FOLDER = '/html/1234567/';
/** Under /own/, the same game with the headers of our own address. */
const OWN = '/own/';
const headers = readHeadersFile(readFileSync(join(dist, '_headers'), 'utf8')).filter(([name]) => name !== 'Strict-Transport-Security');
const serve = (answer: Parameters<typeof createServer>[1]) => new Promise<{ server: Server; port: number }>((done) => {
  const server = createServer({}, answer).listen(0, '127.0.0.1', () => { done({ server, port: (server.address() as { port: number }).port }); });
});
const game = await serve((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  // A sign-in's cookie, as the API gives it: sent back or not.
  if (path === '/cookie') return void res.setHeader('Set-Cookie', 'signed=in; Path=/; HttpOnly; SameSite=Lax').end(req.headers.cookie ?? '');
  const folder = [FOLDER, OWN].find((start) => path.startsWith(start)), file = join(dist, normalize(`/${folder ? path.slice(folder.length) || 'index.html' : ''}`));
  if (!folder || !file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  for (const [name, value] of folder === OWN ? headers : []) res.setHeader(name, value);
  res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream').end(readFileSync(file));
});
// 127.0.0.1 and localhost are two sites to a browser, and both as safe as https.
const gameAt = `http://127.0.0.1:${game.port}`;
const around = await serve((req, res) => {
  const { searchParams } = new URL(req.url ?? '/', 'http://localhost');
  res.setHeader('Content-Type', 'text/html').end(`<!doctype html><title>Another site</title><body style="margin:0;height:3000px"><h1>Another site</h1>
<iframe src="${gameAt}${searchParams.get('own') ? OWN : FOLDER}index.html" allow="${searchParams.get('allow') ?? ''}" style="display:block;border:0" width="${searchParams.get('width') ?? 960}" height="${searchParams.get('height') ?? 600}"></iframe>`);
});
const pageAt = `http://localhost:${around.port}/`;
const EVERYTHING = 'autoplay; fullscreen; gamepad; screen-wake-lock; xr-spatial-tracking; clipboard-write';

const IGNORED = [/Failed to load resource: the server responded with a status of 404/, /\[blocked\]|permissions? policy|feature policy/i, /Cookie .signed. has been rejected/]; // the last is an answer of the try
const problems: string[] = [], told: [string, string][] = [];
const tell = (what: string, how: unknown) => { told.push([what, String(how)]); console.log(`  ${what}: ${how}`); };

/** Another site's page with the game in it. */
async function open(context: BrowserContext, query: Record<string, string>, expected?: RegExp) {
  const page = await context.newPage(), name = JSON.stringify(query);
  page.setDefaultTimeout(TIMEOUT_MS);
  page.on('pageerror', (err) => problems.push(`${name}: page error: ${err.stack ?? err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error' && ![...IGNORED, ...(expected ? [expected] : [])].some((re) => re.test(msg.text()))) problems.push(`${name}: console error: ${msg.text()}`); });
  await page.goto(`${pageAt}?${new URLSearchParams(query)}`);
  const frame = page.frames().find((f) => f !== page.mainFrame())!;
  return { page, frame };
}

/** What the browser lets the page in the frame do, each tried as the game does. */
const allowed = (frame: Frame | Page) => frame.evaluate(async () => {
  const tried = async (run: () => unknown) => {
    try { return String(await Promise.race([Promise.resolve(run()), new Promise((over) => { setTimeout(over, 3000, 'no answer'); })])); } catch (err) { return `refused (${(err as Error).name})`; }
  };
  const nav = navigator as Navigator & { xr?: { isSessionSupported(mode: string): Promise<boolean> }; wakeLock?: { request(type: string): Promise<{ release(): Promise<void> }> } };
  return {
    'Controllers': await tried(() => (navigator.getGamepads() ? 'can be read' : 'none')),
    'Full screen': String(document.fullscreenEnabled),
    'VR': await tried(() => nav.xr?.isSessionSupported('immersive-vr') ?? 'not in this browser'),
    'The screen kept on': await tried(async () => { const lock = await nav.wakeLock?.request('screen'); await lock?.release(); return lock ? 'yes' : 'not in this browser'; }),
    'Saves (localStorage)': await tried(() => { localStorage.setItem('try', '1'); return localStorage.getItem('try') === '1'; }),
    'Maps kept (Cache API)': await tried(async () => !!await caches.open('try')),
    'Recordings kept (IndexedDB)': await tried(() => new Promise((done, fail) => { const asked = indexedDB.open('try'); asked.onsuccess = () => { done(true); }; asked.onerror = () => { fail(asked.error); }; })),
    'The sign-in cookie': await tried(async () => { await fetch('/cookie'); return await (await fetch('/cookie')).text() ? 'kept' : 'not kept'; }),
  };
});

/** Counts what arrives in the frame. */
const listen = (frame: Frame) => frame.evaluate(() => {
  const seen = { keydown: 0, wheel: 0 };
  Object.assign(globalThis, { seen });
  for (const name of ['keydown', 'wheel'] as const) addEventListener(name, () => { seen[name]++; }, { capture: true, passive: true });
});
const seen = (frame: Frame) => frame.evaluate(() => ({ ...(globalThis as unknown as { seen: { keydown: number; wheel: number } }).seen }));

const browser = await ENGINES[engine].launch({
  headless: !args.includes('--headed'),
  ...(engine === 'chromium' ? { args: drawWith(!!process.env.CI) } : engine === 'firefox' ? { firefoxUserPrefs: { 'webgl.force-enabled': true } } : {}),
});
const newContext = () => browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
/** Each in windows of its own that are closed after it, also when it fails: two games at once are slow without a graphics card. */
const step = async (name: string, run: (context: BrowserContext) => Promise<void>, own?: BrowserContext) => {
  const context = own ?? await newContext();
  console.log(name);
  told.push([name, '']);
  let late: NodeJS.Timeout | undefined;
  try {
    await Promise.race([run(context), new Promise((_, fail) => { late = setTimeout(() => { fail(new Error(`not over after ${STEP_MS / 60_000} minutes`)); }, STEP_MS); })]);
  } catch (err) { problems.push(`${name}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`); }
  clearTimeout(late);
  for (const page of context.pages()) await page.close();
  if (!own) await context.close();
};
try {
  await step('At its own address, to compare', async (context) => {
    const page = await context.newPage();
    await page.goto(`${gameAt}${FOLDER}index.html`);
    await page.locator('button.continue').waitFor();
    for (const [what, how] of Object.entries(await allowed(page))) tell(what, how);
  });
  const context = await newContext();
  await step('A frame that is allowed everything', async () => {
    const { page, frame } = await open(context, { allow: EVERYTHING });
    await frame.locator('button.continue').waitFor();
    for (const [what, how] of Object.entries(await allowed(frame))) tell(what, how);
    await listen(frame);
    await page.keyboard.press('ArrowDown');
    const scrolled = () => page.evaluate(() => scrollY);
    tell('Keys before a click in the game', (await seen(frame)).keydown ? 'arrive' : 'do not arrive');
    await page.waitForTimeout(500);
    tell('The page around moves with them', await scrolled() > 0);
    await page.evaluate(() => { scrollTo(0, 0); });
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(1000);
    tell('The mouse wheel over the game', `${(await seen(frame)).wheel ? 'arrives' : 'does not arrive'}, and the page around ${await scrolled() > 0 ? 'scrolls' : 'stays'}`);
    await page.evaluate(() => { scrollTo(0, 0); });
    await flyFromWelcome(frame);
    await checkPicture(frame);
    await checkFlight(frame);
    const before = (await seen(frame)).keydown;
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
    tell('An arrow key in flight', `${(await seen(frame)).keydown > before ? 'arrives' : 'does not arrive'}, and the page around ${await scrolled() > 0 ? 'scrolls' : 'stays'}`);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(1000);
    const moved = await scrolled();
    tell('The mouse wheel in flight', `the page around ${moved > 0 ? 'scrolls' : 'stays'}`);
    if (moved > 0) problems.push(`in flight, the mouse wheel scrolls the page around the game, over ${await frame.evaluate(() => [...document.querySelectorAll(':hover')].pop()?.outerHTML.slice(0, 200))}`);
    await page.evaluate(() => { scrollTo(0, 0); });
    await page.mouse.click(600, 20); // on the page around, and back
    const away = (await seen(frame)).keydown;
    await page.keyboard.press('KeyW');
    tell('Keys after a click beside the game', (await seen(frame)).keydown > away ? 'arrive' : 'do not arrive');
    // A tab of its own, as a sign-in would need.
    const game = frame.locator('canvas').first(), popup = page.waitForEvent('popup', { timeout: 5000 }).catch(() => undefined);
    await game.click({ position: { x: 480, y: 200 } });
    await frame.evaluate((url) => { window.open(url); }, `${gameAt}/cookie`);
    const tab = await popup;
    tell('A tab of its own from the game', tab ? 'opens' : 'does not open');
    await tab?.close();
  }, context);
  await step('The same page opened again, and the game at its own address', async () => {
    const { page, frame } = await open(context, { allow: EVERYTHING }, /asset_load/); // it leaves while the aircraft loads
    await frame.getByRole('button', { name: /Free flight/ }).or(frame.locator('button.continue')).first().waitFor();
    const saved = () => localStorage.getItem('try') === '1'; // allowed() left it there
    tell('The save after the page is opened again', await frame.evaluate(saved) ? 'there' : 'gone');
    await page.goto(`${gameAt}${FOLDER}index.html`);
    await page.locator('#app > *').first().waitFor();
    tell('The same save at the game’s own address', await page.evaluate(saved) ? 'there' : 'not there: kept apart');
  }, context);
  await step('Full screen in the frame', async () => {
    const { page, frame } = await open(context, { allow: EVERYTHING }, /asset_load/);
    await frame.getByRole('button', { name: /Free flight/ }).or(frame.locator('button.continue')).first().waitFor();
    await page.mouse.click(480, 200);
    tell('Full screen asked for after a click', await frame.evaluate(() => Promise.race([document.documentElement.requestFullscreen().then(() => `yes, ${innerWidth} x ${innerHeight}`), new Promise((over) => { setTimeout(over, 3000, 'no answer'); })]).catch((err: Error) => `refused (${err.name})`)));
  }, context);
  await context.close();
  await step('A frame that is allowed nothing', async (context) => {
    const { frame } = await open(context, {});
    await frame.locator('button.continue').or(frame.getByRole('button', { name: /Free flight/ })).first().waitFor();
    for (const [what, how] of Object.entries(await allowed(frame)).slice(0, 4)) tell(what, how);
    await flyFromWelcome(frame);
    await checkPicture(frame);
    await checkFlight(frame);
  });
  await step('A browser that refuses the frame saves and controllers', async (strict) => {
    // Before the game's own code: as a browser set to refuse all cookies, and a frame that may not read controllers.
    await strict.addInitScript(() => {
      const refuse = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
      for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, name, { configurable: true, get: refuse });
      IDBFactory.prototype.open = refuse;
      CacheStorage.prototype.open = () => Promise.reject(new DOMException('The operation is insecure.', 'SecurityError'));
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // else the game reads no controllers
      Navigator.prototype.getGamepads = refuse;
    });
    const { frame } = await open(strict, {}, /profile_(load|save)/); // it says that it could not save, and goes on
    await flyFromWelcome(frame);
    await checkPicture(frame);
    await checkFlight(frame);
    tell('The game', 'flies');
  });

  await step('Small frames', async () => {
    for (const [width, height] of [[960, 540], [800, 600], [640, 480], [640, 360], [480, 320]]) {
      const small = await newContext(), { frame } = await open(small, { width: String(width), height: String(height), allow: EVERYTHING });
      const go = frame.locator('button.continue'), fly = frame.getByRole('button', { name: 'Fly', exact: true }), free = frame.getByRole('button', { name: /Free flight/ });
      await go.or(free).first().waitFor();
      await Promise.race([go.click(), go.waitFor({ state: 'detached' })]);
      await free.click();
      await fly.waitFor();
      const box = await fly.evaluate((button) => { const r = button.getBoundingClientRect(); return { seen: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, wide: document.documentElement.scrollWidth > innerWidth }; });
      const phone = await frame.evaluate(() => matchMedia('((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px))').matches);
      tell(`${width} x ${height}`, `${phone ? 'the phone layout' : 'the computer layout'}, Fly ${box.seen ? 'in sight' : 'out of sight'}${box.wide ? ', wider than the frame' : ''}`);
      await small.close();
    }
  });

  await step('Our own address in their frame', async (own) => {
    const page = await own.newPage();
    await page.goto(`${pageAt}?own=1`);
    await page.waitForTimeout(3000);
    const shown = await Promise.all(page.frames().slice(1).map((f) => Promise.race([f.locator('#app').count().catch(() => 0), page.waitForTimeout(5000)])));
    tell('With today’s headers', shown.some(Boolean) ? 'shown' : 'refused');
  });
} finally {
  await browser.close();
  for (const { server } of [game, around]) { server.closeAllConnections(); server.close(); }
}

console.log(`\n${engine}:\n${told.map(([what, how]) => (how ? `| ${what} | ${how} |` : `**${what}**`)).join('\n')}`);
if (problems.length) {
  console.error(`\nThe game does not hold in a frame in ${engine}:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`\nThe game flies in a frame in ${engine}.`);
