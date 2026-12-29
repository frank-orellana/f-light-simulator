// The tools an agent has (modelMcp.ts), through a real MCP client: on the files with no editor open,
// and with editor windows played by the test.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { newModel } from '../../../../packages/core/src/model/edits.ts';
import type { Model } from '../../../../packages/core/src/model/model.ts';
import { modelToJson } from '../../../../packages/core/src/model/modelJson.ts';
import { Refused, type EditorWindow } from '../editorWindows.ts';
import { saveModel } from '../modelFiles.ts';
import { modelMcp } from '../modelMcp.ts';
import { revisionOf, type Asks, type EditorState } from '../src/agentProtocol.ts';

const dir = mkdtempSync(join(tmpdir(), 'model-mcp-'));
const dirs = {
  root: dir, models: join(dir, 'packages/core/src/data/models'), registry: join(dir, 'packages/core/src/model/models.ts'), glbs: join(dir, 'glbs'), surfaces: join(dir, 'surfaces'),
  imported: join(dir, 'imported'), names: join(dir, 'modelNames.es.ts'), deleted: join(dir, '.cache/deleted-models'),
};
execFileSync('git', ['init', '-q', dir]);
writeFileSync(dirs.names, 'export const es = {\n  // nature\n};\n');
for (const d of [dirs.models, dirname(dirs.registry), dirs.surfaces]) mkdirSync(d, { recursive: true });
const URL_OF_EDITOR = 'http://localhost:5180/?model';

/** A window with a model open, as ModelEditor.vue answers. */
class FakeWindow implements EditorWindow {
  on = 'this PC' as const;
  asked: string[] = [];
  model: Model;
  unsaved: boolean;
  constructor(model: Model, unsaved = false) {
    this.model = model;
    this.unsaved = unsaved;
  }
  state = (): EditorState => ({ model: this.model, unsaved: this.unsaved, neverSaved: false, picked: 'box', camera: { from: [1, 2, 3], to: [0, 0, 0] } });
  ask: EditorWindow['ask'] = async (name, ask) => {
    this.asked.push(name);
    if (name === 'picture') return 'data:image/jpeg;base64,AAAA' as never;
    if (name === 'change') {
      const { revision, model } = ask as Asks['change']['ask'];
      if (revision !== revisionOf(this.model)) throw new Refused('revision');
      this.model = model;
      this.unsaved = true;
    }
    if (name === 'open' || name === 'create') {
      if (this.unsaved) throw new Refused('unsaved');
      this.model = name === 'create' ? (ask as Asks['create']['ask']).model : newModel((ask as Asks['open']['ask']).id);
      this.unsaved = name === 'create';
    }
    if (name === 'save') this.unsaved = false;
    return this.state() as never;
  };
}
let windows: FakeWindow[] = [];
const http = createServer(modelMcp({ dirs, windows: async () => windows, places: () => [{ name: 'Town', kinds: ['used'] }] as never, url: () => URL_OF_EDITOR }));
const client = new Client({ name: 'test', version: '1' });
before(async () => {
  await new Promise<void>((done) => { http.listen(0, '127.0.0.1', done); });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`)));
});
beforeEach(() => { windows = []; });
after(async () => {
  await client.close();
  http.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const { content, isError } = await client.callTool({ name, arguments: args });
  return { text: (content as { text?: string }[])[0].text ?? '', isError: !!isError, content: content as { type: string }[] };
}
async function ok(name: string, args?: Record<string, unknown>) {
  const { text, isError } = await call(name, args);
  assert.ok(!isError, text);
  return JSON.parse(text.split('\n')[0]) as { id: string; revision: string; unsaved?: boolean; made?: string[]; kept: string; models: { id: string; usedBy: string[] }[] };
}
async function refused(why: RegExp, name: string, args?: Record<string, unknown>) {
  const { text, isError } = await call(name, args);
  assert.ok(isError, `${name} was not refused: ${text}`);
  assert.match(text, why);
}
const fileOf = (id: string) => join(dirs.models, `${id}.json`);

test('nine tools, their words short enough for a client to keep', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['create_model', 'delete_model', 'edit_model', 'list_models', 'open_model', 'picture', 'read_model', 'save_model', 'selection']);
  for (const t of tools) assert.ok(t.description!.length < 2048, t.name); // Claude Code cuts them there
  assert.ok(client.getInstructions()!.length < 2048);
});

test('no editor open: create, edit, read, list and delete work on the files', async () => {
  const made = await ok('create_model', { id: 'hut', spanishName: 'Cabaña', category: 'nature' });
  assert.ok(existsSync(fileOf('hut')));
  assert.match(readFileSync(dirs.names, 'utf8'), /hut: 'Cabaña'/);
  const edits = [{ do: 'duplicate', part: newModel('hut').parts[0].id, id: 'second' }];
  const next = await ok('edit_model', { id: 'hut', revision: made.revision, edits });
  assert.deepEqual(next.made, ['second']);
  await refused(/has changed since/, 'edit_model', { id: 'hut', revision: made.revision, edits });
  assert.equal((await ok('read_model', { id: 'hut' })).revision, next.revision);
  assert.deepEqual((await ok('list_models', { query: 'cabaña' })).models.map((m) => m.id), ['hut']);
  const { kept } = await ok('delete_model', { id: 'hut' });
  assert.ok(!existsSync(fileOf('hut')) && existsSync(kept), kept);
});

test('no editor open: what needs one says so, with its address', async () => {
  for (const [name, args] of [['selection', {}], ['picture', {}], ['open_model', { id: 'hut' }], ['read_model', {}]] as const) await refused(/not open.*http:\/\/localhost:5180\/\?model/, name, args);
});

test('a bad or taken id, a missing or taken Spanish name, a bad edit', async () => {
  saveModel(dirs, 'gate', modelToJson(newModel('gate')), 'Puerta');
  const good = { id: 'gate2', spanishName: 'Otra', category: 'nature' };
  await refused(/lower case letter/, 'create_model', { ...good, id: '../up' });
  await refused(/this id already/, 'create_model', { ...good, id: 'gate' });
  await refused(/needs spanishName/, 'create_model', { ...good, spanishName: ' ' });
  await refused(/this Spanish name/, 'create_model', { ...good, spanishName: 'Puerta' });
  await refused(/no such model/, 'create_model', { ...good, copyOf: 'gone' });
  await refused(/no such model/, 'read_model', { id: '../../secret' });
  await refused(/lower case letter/, 'delete_model', { id: '../../secret' });
  const { revision } = await ok('read_model', { id: 'gate' });
  await refused(/edit 1 of 1 \(remove\): no part 'x'/, 'edit_model', { id: 'gate', revision, edits: [{ do: 'remove', part: 'x' }] });
  await refused(/edits/, 'edit_model', { id: 'gate', revision, edits: [{ do: 'explode' }] });
});

test('an open model is changed in the editor, never in its file', async () => {
  saveModel(dirs, 'arch', modelToJson(newModel('arch')), 'Arco');
  const window = new FakeWindow(newModel('arch')), before = readFileSync(fileOf('arch'), 'utf8');
  windows = [window];
  const { revision } = await ok('read_model', {});
  const next = await ok('edit_model', { id: 'arch', revision, edits: [{ do: 'settings', set: { category: 'nature' } }] });
  assert.equal(next.unsaved, true);
  assert.equal(window.model.category, 'nature');
  assert.equal(readFileSync(fileOf('arch'), 'utf8'), before);
  await refused(/open_model first/, 'edit_model', { id: 'gate', revision, edits: [{ do: 'settings', set: {} }] });
  assert.equal((await call('picture', { side: 'front' })).content[0].type, 'image');
  assert.equal((await ok('save_model', { id: 'arch' })).unsaved, false);
});

test("the user's unsaved changes are kept: open, create and delete refuse", async () => {
  windows = [new FakeWindow(newModel('arch'), true)];
  await refused(/unsaved changes/, 'open_model', { id: 'gate' });
  await refused(/unsaved changes/, 'create_model', { id: 'newOne', spanishName: 'Nuevo', category: 'nature' });
  await refused(/unsaved changes/, 'delete_model', { id: 'arch' });
  assert.ok(existsSync(fileOf('arch')) && !existsSync(fileOf('newOne')));
});

test('two windows: the first (last used) answers; a delete asks both', async () => {
  const [last, other] = windows = [new FakeWindow(newModel('gate')), new FakeWindow(newModel('arch'), true)];
  assert.equal((await ok('selection')).id, 'gate');
  assert.equal(other.asked.length, 0);
  await refused(/unsaved changes/, 'delete_model', { id: 'arch' });
  other.unsaved = false;
  await ok('delete_model', { id: 'arch' });
  assert.ok(other.asked.includes('deleted') && !last.asked.includes('deleted'));
});

test('a model in use is not deleted, and its uses are named', async () => {
  saveModel(dirs, 'post', modelToJson(newModel('post')), 'Poste');
  saveModel(dirs, 'fence', modelToJson({ ...newModel('fence'), parts: [{ id: 'g', shape: 'group', from: 'post', parts: newModel('x').parts }] }), 'Valla');
  await refused(/used by.*fence/, 'delete_model', { id: 'post' });
  assert.ok(existsSync(fileOf('post')));
});
