// Exercise the same preview opened by both Geodata 3D buttons.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { devServer, launch, perf, withoutWorld } from './game.ts';

const server = process.env.TREE_PREVIEW_URL ? { url: process.env.TREE_PREVIEW_URL, close: async () => {} } : await devServer();
const browser = await launch();
try {
  const page = await browser.newPage({ locale:'en-US', viewport:{width:1366,height:768} });
  const folder = join(perf,'tree-preview');
  mkdirSync(folder,{recursive:true});
  if (!process.env.TREE_PREVIEW_URL) await withoutWorld(page,server.url);
  page.setDefaultTimeout(90000);
  const failures: string[] = [];
  page.on('pageerror',e=>failures.push(e.message));
  page.on('response', r=>{
    if (r.url().includes('/tree-review/')) {
      console.log(r.status(),r.url());
      if(!r.ok()) failures.push(r.url());
    }
  });
  await page.goto(server.url+'?preview=marshfield');
  const hud = page.locator('.poi-hud');
  const click = (name:string) => hud.getByRole('button',{name,exact:true}).click();
  const shot = async (name:string) => {
    await page.waitForTimeout(2500);
    console.log(name,await hud.locator('.grid').innerText());
    await page.screenshot({path:join(folder,name+'.png')});
  };
  await click('medium');
  await click('Focus oak');
  await shot('original');
  await click('Experimental');
  await hud.getByText('Fixed foliage loaded',{exact:true}).waitFor();
  await shot('new');
  for (const value of ['O1','P3','fold','0','60']) {
    const select = hud.locator('select').filter({has:page.locator('option[value="'+value+'"]')});
    await select.selectOption(value);
    await hud.getByText('Fixed foliage loaded',{exact:true}).waitFor();
  }
  await shot('alternate');
  await click('Focus pine');
  await shot('pine');
  await click('Focus oak');
  await click('Original');
  await shot('restored');
  if (failures.length || !page.url().includes('tree_model=old')) throw Error(JSON.stringify(failures));
} finally {
  await browser.close();
  await server.close();
}
