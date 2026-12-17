// Run from repo root with pnpm exec node apps/web/e2e/treeTrial.ts [adb serial ...].
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { devServer, launch, openGame, perf } from './game.ts';
import type { BenchResult } from '../src/dev/bench.ts';

const server = await devServer();
const port = 'tcp:' + new URL(server.url).port;
const folder = join(perf, 'tree-trial-' + Date.now());
mkdirSync(folder, { recursive: true });
console.log(folder);
const cases = {
  old: { tree_model: 'old' },
  new: { tree_model: 'new', tree_range: 'preset' },
  close: { tree_model: 'new', tree_range: '35' },
  mid: { tree_model: 'new', tree_range: '60' },
  near: { tree_model: 'new', tree_lod: '0', tree_range: '35' },
  alternate: { tree_model: 'new', tree_oak: 'O1', tree_pine: 'P3' },
  fit: { tree_model: 'new', tree_card: 'fit' },
  fold: { tree_model: 'new', tree_card: 'fold' },
  repeat: { tree_model: 'old' },
};
async function trial(serial?: string) {
  const adb = (...cmd: string[]) => execFileSync('adb', ['-s', serial!, ...cmd], { encoding: 'utf8' }).trim();
  const device = serial ? adb('shell','getprop','ro.product.model').replace(/\W/g,'') : 'desktop';
  let forward: string | undefined, reversed = false, browser: Browser | undefined, tab: Page | undefined;
  const size = process.env.TREE_SMALL ? { width: 720, height: 360 } : { width: 1280, height: 720 };
  const preset = process.env.TREE_PRESET ?? 'medium';
  try {
    if (serial) {
      forward = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote');
      adb('reverse', '--no-rebind', port, port);
      reversed = true;
      browser = await chromium.connectOverCDP('http://127.0.0.1:' + forward, { timeout: 15000 });
    } else browser = await launch();
    for (const [name, options] of Object.entries(cases)) {
      if (process.env.TREE_CASES && !process.env.TREE_CASES.split(',').includes(name)) continue;
      console.log(device, name, 'loading');
      if (serial) {
        tab = await browser.contexts()[0].newPage();
        await tab.bringToFront();
        const session = await tab.context().newCDPSession(tab);
        await session.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
      }
      const {page,call} = await openGame(browser,server.url,{...options,preset,aircraft:'tourer',season:'summer',size},tab);
      tab = page;
      page.on('console', m => { if (/trees:|experimental trees|shader error/i.test(m.text())) console.warn(device,m.text()); });
      if (await page.evaluate(() => document.hidden)) throw Error('Chrome is not in front');
      for (const scene of (process.env.TREE_SCENES ?? 'woods').split(',')) {
        const file = join(folder,[device,preset,name,scene].join('-'));
        const result = await call<BenchResult>('run',scene);
        const active = await page.evaluate<string[]>(`(() => {
          const {data, length} = globalThis.__bench.scene().getActiveMeshes();
          return data.slice(0, length).filter(m => m.name.startsWith('treeReview_')).map(m => m.name);
        })()`);
        const expected = options.tree_model === 'new' && preset !== 'low';
        if ((scene === 'woods' && expected !== !!active.length) || !result.settled || result.interrupted) throw Error('Invalid sample '+JSON.stringify({active,result}));
        console.log(device,name,scene,result.fps,result.interval.p95,result.cpu.median,result.triangles,result.draws,result.textures,active);
        writeFileSync(file+'.json',JSON.stringify({device,name,options,active,report:await call('report',{[scene]:result})},null,2));
        // Capture the actual render buffer. Android page screenshots may tile the emulated viewport.
        const png = await page.evaluate(() => new Promise<string>(resolve => {
          const scene = (globalThis as any).__bench.scene();
          scene.onAfterRenderObservable.addOnce(() => resolve(scene.getEngine().getRenderingCanvas().toDataURL()));
        }));
        writeFileSync(file+'.png', Buffer.from(png.split(',')[1], 'base64'));
      }
      await tab.close();
      tab = undefined;
    }
  } catch (e) {
    console.error(device,e);
    process.exitCode=1;
  } finally {
    await tab?.close().catch(()=>{});
    await browser?.close().catch(()=>{});
    if (forward) adb('forward','--remove','tcp:'+forward);
    if (reversed) adb('reverse','--remove',port);
  }
}
try {
  const devices = process.argv.slice(2);
  if (devices.length) await Promise.all(devices.map(trial));
  else await trial();
} finally {
  await server.close();
}
