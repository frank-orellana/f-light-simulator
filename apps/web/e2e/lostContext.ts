// Takes the graphics context from the game and gives it back, as a phone that slept or a driver that restarted does,
// with a picture and what the scene holds before and after each time:
//   pnpm lost-context                     over Marshfield, twice
//   pnpm lost-context --map kbos --times 3
// Options: --eye x,y,z and --look x,y,z (where from, where to), --preset, --aircraft, --out folder.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, openGame, perf } from './game.ts';
import { countGraphics, type Graphics } from './screens.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    map: { type: 'string', default: 'marshfield' }, times: { type: 'string', default: '2' },
    eye: { type: 'string', default: '-300,150,-500' }, look: { type: 'string', default: '200,0,400' },
    preset: { type: 'string', default: 'high' }, aircraft: { type: 'string', default: 'tourer' },
    out: { type: 'string', default: join(perf, 'lost-context') },
  },
});
const point = (text: string) => text.split(',').map(Number);
const AWAY_MS = 1000, BACK_MS = 30_000;
mkdirSync(args.out, { recursive: true });

const server = await devServer();
const browser = await launch();
try {
  const tab = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 720 } });
  await tab.addInitScript(countGraphics);
  const { page, call } = await openGame(browser, server.url, {
    aircraft: args.aircraft, preset: args.preset, season: 'summer', map: args.map, world: true,
  }, tab);
  const devtools = await page.context().newCDPSession(page);
  const said = new Map<string, number>();
  page.on('console', (message) => {
    if (!['error', 'warning'].includes(message.type())) return;
    const text = message.text().slice(0, 200);
    said.set(text, (said.get(text) ?? 0) + 1);
  });
  await page.addStyleTag({ content: '#app > :not(canvas) { visibility: hidden !important }' });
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
    for (const [text, count] of said) console.log(`  ${count} x ${text}`);
    said.clear();
  };
  await picture('before');
  for (let time = 1; time <= Number(args.times); time++) {
    await page.evaluate((away) => {
      (globalThis as any).__lost = (globalThis as any).__bench.scene();
      const gl = document.querySelector<HTMLCanvasElement>('#app > canvas')!.getContext('webgl2')!, taker = gl.getExtension('WEBGL_lose_context')!;
      taker.loseContext();
      setTimeout(() => taker.restoreContext(), away);
    }, AWAY_MS);
    await page.waitForTimeout(AWAY_MS + 500);
    await page.waitForFunction(() => {
      try {
        return (globalThis as any).__bench.scene() !== (globalThis as any).__lost;
      } catch { return false; } // no renderer yet
    }, undefined, { timeout: BACK_MS });
    await page.evaluate(() => { delete (globalThis as any).__lost; }); // it would keep the old scene
    await picture(`after-${time}`);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
process.exit();
