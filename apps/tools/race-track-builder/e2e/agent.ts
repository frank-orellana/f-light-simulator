// An agent's whole round through the model editor, for real (`pnpm --filter race-track-builder agent-trial`):
// a builder of its own, the editor open in a browser, and a real MCP client. Makes a model, changes it,
// undoes in the page, saves, starts the server again, deletes; and checks that the repo is as it was.
// Its pictures, to look at: .cache/agent-trial.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createServer } from 'vite';
import { launch } from '../../../web/e2e/game.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const root = join(import.meta.dirname, '..'), repo = join(root, '../../..'), pictures = join(repo, '.cache/agent-trial');
// In two halves: a file that has a model's whole name would stop its deletion.
const ID = ['agent', 'Trial'].join('');
const status = () => execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' });
const step = (text: string) => console.log(`- ${text}`);

mkdirSync(pictures, { recursive: true });
const before = status();
const server = await createServer({ root, logLevel: 'warn', server: { port: 5330, host: '127.0.0.1' } });
await server.listen();
const url = server.resolvedUrls!.local[0], browser = await launch(), client = new Client({ name: 'agent-trial', version: '1' });

async function call(name: string, args: Record<string, unknown> = {}) {
  const { content, isError } = await client.callTool({ name, arguments: args });
  const [first] = content as { text?: string; data?: string }[];
  return { isError: !!isError, text: first.text ?? '', data: first.data };
}
async function ok(name: string, args?: Record<string, unknown>) {
  const { isError, text } = await call(name, args);
  assert.ok(!isError, `${name}: ${text}`);
  return JSON.parse(text.split('\n')[0]) as { id: string; revision: string; unsaved: boolean; picked: string | null; kept: string };
}
async function refused(why: RegExp, name: string, args?: Record<string, unknown>) {
  const { isError, text } = await call(name, args);
  assert.ok(isError, `${name} was not refused`);
  assert.match(text, why);
}
async function picture(side: string, file: string) {
  const { data, text } = await call('picture', { side });
  assert.ok(data, text);
  writeFileSync(join(pictures, `${file}.jpg`), Buffer.from(data, 'base64'));
}
const edit = async (revision: string, ...edits: unknown[]) => (await ok('edit_model', { id: ID, revision, edits })).revision;

try {
  await client.connect(new StreamableHTTPClientTransport(new URL('mcp', url)));
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  page.on('pageerror', (e) => { console.error('page:', e.message); process.exitCode = 1; });
  await page.goto(`${url}?model=kerb`);
  await page.waitForSelector('.steps li:nth-child(2)', { timeout: 90_000 }); // the models have loaded
  assert.equal((await ok('selection')).id, 'kerb');
  step('the editor answers');

  let { revision } = await ok('create_model', { id: ID, spanishName: 'Prueba de agente', category: 'indoor' });
  revision = await edit(revision,
    { do: 'material', name: 'wood', set: { colour: '#9a6b3f', rough: 0.8 } }, { do: 'material', name: 'steel', set: { colour: '#8a9299', metal: 0.9, rough: 0.4 } },
    { do: 'add', part: { id: 'seat', shape: 'box', at: [0, 0.45, 0], size: [1.6, 0.06, 0.45], bevel: 0.01, material: 'wood', solid: true } },
    { do: 'add', part: { id: 'leg', shape: 'box', at: [0.7, 0.21, 0], size: [0.06, 0.42, 0.4], material: 'steel', mirror: 'x' } }, { do: 'remove', part: 'box' });
  const plain = revision;
  await picture('corner', '1-seat');
  revision = await edit(revision, { do: 'add', part: { id: 'back', shape: 'box', at: [0, 0.75, -0.22], size: [1.6, 0.35, 0.04], pitch: 0.15, material: 'wood' } });
  for (const side of ['corner', 'front', 'left', 'top', 'view']) await picture(side, `2-back-${side}`);
  step('made and changed; pictures taken');

  await refused(/unsaved changes/, 'open_model', { id: 'kerb' });
  await refused(/has changed since/, 'edit_model', { id: ID, revision: plain, edits: [{ do: 'remove', part: 'back' }] });
  await page.keyboard.press('Control+z');
  assert.equal((await ok('selection')).revision, plain);
  await page.keyboard.press('Control+y');
  assert.equal((await ok('selection')).revision, revision);
  step('one call is one undo in the page; an old revision and lost changes are refused');

  await page.evaluate(() => { document.body.dataset.same = 'yes'; });
  assert.equal((await ok('save_model', { id: ID })).unsaved, false);
  await new Promise((r) => setTimeout(r, 3000)); // a restart would come now
  const longer = await edit(revision, { do: 'resize', part: 'seat', factors: [1.2, 1, 1] });
  assert.equal(await page.evaluate(() => document.body.dataset.same), 'yes', 'the page was loaded again by the save');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal((await ok('selection')).revision, plain);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  assert.equal((await ok('selection')).revision, longer);
  step('a new model saved: same page, same connection, and undo goes back past the save');

  await ok('save_model', { id: ID });
  await server.restart();
  revision = await edit(longer, { do: 'change', part: 'seat', set: { mass: 12 } });
  await picture('corner', '3-after-restart');
  step('the server started again: the same client goes on');

  await refused(/unsaved changes/, 'delete_model', { id: ID });
  await ok('save_model', { id: ID });
  const { kept } = await ok('delete_model', { id: ID });
  assert.notEqual((await ok('selection')).id, ID);
  rmSync(kept, { recursive: true });
  step('deleted, and its kept copy too');
} finally {
  if ((await call('read_model', { id: ID }).catch(() => ({ isError: true }))).isError === false) {
    await call('save_model', { id: ID });
    await call('delete_model', { id: ID, mentionsChecked: true });
  }
  await client.close();
  await browser.close();
  await server.close();
}
assert.equal(status(), before, 'the repo is not as it was');
console.log(`The repo is as it was. Pictures: ${pictures}`);
process.exit();
