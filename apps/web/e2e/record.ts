// Records an Xbox controller in the controllers app from start to end, as its owner does, over the entry the owner
// made from telemetry ("Axis 4", no direction on record), and checks what is asked, shown and saved. Nothing real is
// read or written: the page's calls are answered here.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { BrowserMapping, KnownInput } from '@f-light/core/controllers/db';
import { SHIPPED_DB } from '@f-light/core/controllers/shipped';
import { devServer, launch, perf, root } from './game.ts';

const XBOX = SHIPPED_DB.models.find((m) => m.name === 'Xbox One Game Controller')!.id;
interface Pads { __values: number[] }

/** What the pad reads for a move: the standard gamepad, forward is -1. */
const CHANNELS = new Map(SHIPPED_DB.mappings.find((m) => m.id.startsWith(XBOX))!.channels.map((c) => [c.input, c.channel]));
const WAY: Record<string, number> = { right: 1, left: -1, up: -1, down: 1 };

const server = await devServer(join(root, '../tools/game-controllers'));
const browser = await launch();
/** The app with the Xbox plugged in, its stick entries changed by `as`; what it saves goes in `saved`. */
async function app(as: (i: KnownInput) => KnownInput) {
  const db = { ...SHIPPED_DB, inputs: SHIPPED_DB.inputs.map((i) => (i.modelId === XBOX && i.kind === 'stick' ? as({ ...i, axis: undefined, stick: undefined }) : i)) };
  const saved: { inputs: KnownInput[]; mappings: BrowserMapping[] } = { inputs: [], mappings: [] };
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  page.setDefaultTimeout(12_000);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the app would ignore controllers
    const w = globalThis as unknown as Pads;
    w.__values = Array<number>(21).fill(0);
    navigator.getGamepads = () => [{
      id: 'Xbox One Game Controller (STANDARD GAMEPAD)', index: 0, mapping: 'standard', connected: true, timestamp: 0, axes: w.__values.slice(0, 4),
      buttons: w.__values.slice(4).map((value) => ({ pressed: value > 0.5, touched: value > 0, value })),
    }] as unknown as Gamepad[];
  });
  // Only the last matching route answers: all that is not known here is refused, so nothing real is reached.
  await page.route(/\/(api|v1)\/|\/game-file$/, (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/v1/controllers', (route) => route.fulfill({ json: db }));
  await page.route('**/v1/controllers/records/*', (route) => {
    const { record = null, ...rest } = route.request().postDataJSON() as { record?: unknown };
    const r = (record ?? rest) as KnownInput & BrowserMapping;
    if (route.request().url().endsWith('/input')) saved.inputs.push(r); else saved.mappings.push(r);
    return route.fulfill({ json: { record: r } });
  });
  await page.goto(server.url);
  await page.locator('.pad-card button', { hasText: 'Record' }).click();
  await page.locator('.record button', { hasText: 'Start' }).click();
  const title = page.locator('.record .ask');
  const button = (words: string) => page.locator('.record-step button', { hasText: words });
  const put = async (channel: number, value: number) => {
    await page.evaluate(([c, v]) => { (globalThis as unknown as Pads).__values[c] = v; }, [channel, value]);
    await page.waitForTimeout(100);
  };
  /** Holds it there until the page asks for something else. */
  const hold = async (channel: number, value: number) => {
    const says = () => page.locator('.record-step').evaluate((e) => [e.querySelector('.ask'), e.querySelector('.on')].map((x) => x?.textContent).join());
    const before = await says();
    await put(channel, value);
    for (const end = Date.now() + 5000; await says() === before;) {
      assert.ok(Date.now() < end, `Held at ${value} on channel ${channel} and nothing happened: ${before}`);
      await page.waitForTimeout(30);
    }
  };
  /** Makes the two moves asked of a stick, by what the page says; wrong: the other way round. */
  const move = async (input: string, wrong = false) => {
    for (const _ of [1, 2]) {
      const says = (await page.locator('.record-moves .on').textContent())!;
      const way = /right|left|up|down/i.exec(says)![0].toLowerCase();
      await hold(CHANNELS.get(input)!, WAY[way] * (wrong ? -1 : 1));
    }
    await put(CHANNELS.get(input)!, 0);
  };
  return { page, saved, title, button, move, put, hold };
}
const id = (n: number) => `${XBOX}/axis-${n}`;

try {
  const a = await app((i) => i);
  const sticks: string[] = [];
  let wentBack = false;
  for (const input of SHIPPED_DB.inputs.filter((i) => i.modelId === XBOX).sort((x, y) => x.order - y.order || x.label.localeCompare(y.label))) {
    if (input.kind !== 'stick') { await a.hold(CHANNELS.get(input.id)!, 1); await a.put(CHANNELS.get(input.id)!, 0); continue; }
    const name = (await a.title.textContent())!;
    assert.equal(name, input.where, 'the name it was given, not its channel');
    if (sticks.length === 1 && !wentBack) {
      wentBack = true;
      await a.button('Back').click();
      assert.notEqual(await a.title.textContent(), name, 'back to the one before');
      if (await a.page.locator('.record-moves li').count() === 2) await a.move(sticks[0]); else await a.button('Skip').click();
      assert.equal(await a.title.textContent(), name, 'then on from where it was');
    }
    if (input.id === id(4)) {
      assert.match((await a.page.locator('.record-moves li').first().textContent())!, /up/i);
      await a.page.screenshot({ path: join(perf, 'record-axis4.png') });
    }
    await a.move(input.id);
    sticks.push(input.id);
  }
  assert.equal(sticks.length, 4);
  await a.title.filter({ hasText: 'All as it was' }).waitFor();
  // Pitch moved the wrong way: it says so, and once read again it is back at the review.
  await a.page.locator('.record-list button', { hasText: 'Right Joystick' }).filter({ hasNotText: /left|press/i }).click();
  await a.move(id(4), true);
  await a.title.filter({ hasText: 'This changes 1 input' }).waitFor();
  await a.page.screenshot({ path: join(perf, 'record-turned.png') });
  await a.button('Record it again').click();
  await a.move(id(4));
  await a.title.filter({ hasText: 'All as it was' }).waitFor();
  await a.button('Save as tested').click();
  await a.page.locator('.record').waitFor({ state: 'detached' });
  await a.page.waitForTimeout(500);
  assert.deepEqual(Object.fromEntries(a.saved.inputs.map((i) => [i.id, i.axis])), { [id(1)]: 'x', [id(2)]: 'y', [id(3)]: 'x', [id(4)]: 'y' });
  const pitch = a.saved.mappings.at(-1)!.channels.find((c) => c.input === id(4))!;
  assert.deepEqual([pitch.channel, pitch.sign, pitch.reads], [3, undefined, { forward: -1, back: 1 }]);
  await a.page.close();

  // Nothing says which way its sticks go: it asks, and never guesses.
  const b = await app((i) => ({ ...i, actions: [] }));
  while (await b.page.locator('.record-moves li').count()) await b.button('Skip').click();
  await b.page.screenshot({ path: join(perf, 'record-which-way.png') });
  await b.button('Up and down').click();
  assert.match((await b.page.locator('.record-moves li').first().textContent())!, /up/i);
  console.log('Recorded an Xbox controller from start to end: asked, shown and saved right.');
} finally {
  await browser.close();
  await server.close();
}
