// Flies maps on our test site as a player does, in Chromium with this computer's graphics card: each opens by its link (?place=), must draw a
// picture and take off without an error. Takes one picture of each, and all of them on one sheet.
//   pnpm test-site fly kbos hoover-dam             the test site's maps, drafts too
//   pnpm test-site fly kbos --site http://127.0.0.1:4173/   another build of the game
//   pnpm test-site fly kbos --out FOLDER           where the pictures go (usual: apps/web/.perf/site)
// It reads from the site's servers and saves nothing there.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { TEST_SITE } from '../testServers.ts';
import { help } from '../../../scripts/help.ts';
import { checkFlight, checkPicture } from './freeFlight.ts';
import { launch, perf } from './game.ts';

help(import.meta.url);
const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args.splice(at, 2)[1]; };
const site = option('--site') ?? `${TEST_SITE}/play/`, out = resolve(option('--out') ?? join(perf, 'site'));
if (!args.length || args.some((slug) => !/^[\w-]+$/.test(slug))) {
  console.error('Which maps? pnpm test-site fly kbos hoover-dam');
  process.exit(1);
}
const SIZE = { width: 1280, height: 720 }, LOAD_MS = 120_000;
/** For the far scenery, which comes after the flight has begun. */
const SETTLE_MS = 8000, CLIMB_MS = 9000;
mkdirSync(out, { recursive: true });

const browser = await launch(), pictures: string[] = [];
let failed = 0;
for (const slug of args) {
  const context = await browser.newContext({ viewport: SIZE, locale: 'en-US' }), errors: string[] = [];
  await context.route('**/v1/**', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()));
  const page = await context.newPage(), file = join(out, `${slug}.png`), from = Date.now();
  page.setDefaultTimeout(LOAD_MS);
  page.on('pageerror', (err) => errors.push(err.message.slice(0, 200)));
  let took = '';
  try {
    await page.goto(`${site}?place=${slug}`);
    const unknown = page.locator('.hint', { hasText: slug });
    await page.locator('.osd').or(unknown).first().waitFor();
    if (await unknown.isVisible()) throw new Error((await unknown.innerText()).trim());
    await page.locator('.race-loading').waitFor({ state: 'detached' });
    took = `${((Date.now() - from) / 1000).toFixed(1)} s to fly`;
    await page.waitForTimeout(SETTLE_MS);
    await checkPicture(page);
    await checkFlight(page);
    // Up, for a picture of the scenery instead of the ground it stood on.
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ArrowDown');
    await page.waitForTimeout(CLIMB_MS);
    await page.keyboard.up('ArrowDown');
    await page.keyboard.press('KeyV'); // along with the aircraft: from where the pilot stands it is a dot in the sky
    await page.waitForTimeout(2500);
    await page.screenshot({ path: file });
    pictures.push(file);
  } catch (err) { errors.push(err instanceof Error ? err.message.split('\n')[0] : String(err)); }
  if (errors.length) failed++;
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${slug}  ${took}${errors.map((e) => `\n     ${e}`).join('')}`);
  await context.close();
}
await browser.close();

if (pictures.length) {
  const width = 800, height = width * SIZE.height / SIZE.width, sheet = join(out, 'sheet.jpg');
  const parts = await Promise.all(pictures.map(async (file, i) => ({ input: await sharp(file).resize({ width }).toBuffer(), left: i % 2 * width, top: Math.floor(i / 2) * height })));
  await sharp({ create: { width: 2 * width, height: Math.ceil(parts.length / 2) * height, channels: 3, background: '#222' } }).composite(parts).jpeg({ quality: 82 }).toFile(sheet);
  console.log(`Pictures: ${sheet}`);
}
process.exit(failed ? 1 : 0);
