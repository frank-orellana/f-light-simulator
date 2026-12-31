// How many bug reports a device keeps as drafts (platform/bugDrafts.ts); keeping, opening and sending them: e2e "screen bug drafts".
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Draft } from '../src/platform/bugStore.ts';

// Without a browser: nothing is stored or logged here.
const NOTHING = 'data:text/javascript,export const logLine = () => {}, all = async () => [], put = all, remove = all;';
registerHooks({ resolve: (id, context, next) => (/^\.\/bug(Log|Store)$/.test(id) ? { url: NOTHING, shortCircuit: true } : next(id, context)) });

test('ten drafts and 100 MB are kept; one kept already may be changed, and none is thrown out for another', async () => {
  const { DRAFTS_MOST, roomFor } = await import('../src/platform/bugDrafts.ts');
  const draft = (id: string, bytes = 10) => ({ id, pictures: [{ blob: { size: bytes } }], added: [], moment: { files: { log: { size: 5 }, flight: undefined } } }) as unknown as Draft;
  const ten = Array.from({ length: DRAFTS_MOST.count }, (_, i) => draft(`${i}`));
  assert.equal(roomFor(draft('new'), ten.slice(1)), undefined);
  assert.equal(roomFor(draft('new'), ten), 'many');
  assert.equal(roomFor(draft('3', 2000), ten), undefined);
  assert.equal(roomFor(draft('b', 60_000_000), [draft('a', 60_000_000)]), 'large');
  assert.equal(roomFor(draft('a', 60_000_000), [draft('a', 60_000_000)]), undefined);
});
