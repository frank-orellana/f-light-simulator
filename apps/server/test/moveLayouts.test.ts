import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDb } from '@f-light/core/controllers/db';
import { layoutProblems } from '@f-light/core/controllers/layouts';
import { d1ControllerStore } from '../src/d1/controllerStore.ts';
import { movedLayouts } from '../src/d1/moveLayouts.ts';
import { sqliteD1 } from './sqliteD1.ts';

const meta = { status: 'guessed' as const, sources: [], editedBy: 'owner' as const, updatedAt: 1 };
const ch = (input: string, channel: number) => ({ input: `pad/${input}`, channel, status: 'guessed' as const, sources: [] });
type Match = Parameters<typeof movedLayouts>[1][number]['match'];
const old = (id: string, match: Partial<Match>, b: number, tested = true) => ({
  ...meta, id: `pad/usb/${id}`, connectionId: 'pad/usb', channels: [ch('a', 0), ch('b', b)],
  match: { key: '1234:abcd', axes: 2, buttons: 8, ...match },
  ...(tested && { status: 'tested' as const, tested: { by: 'owner', browser: 'x', os: 'windows', platform: 'web' as const, at: '2026-12-24' } }),
});
const usb = { id: 'pad/usb', modelId: 'pad', kind: 'usb' as const, ...meta };
const win = { os: 'windows', platform: 'web' as const };

test('the mapping tried in Chrome is the one for any browser; another keeps only what differs', () => {
  const { layouts, mappings } = movedLayouts([usb], [
    old('desktop', { ...win, browser: 'chromium', platform: 'electron' }, 7), old('firefox', { ...win, browser: 'gecko', ids: ['Pad'] }, 5),
    old('chrome', { ...win, browser: 'chromium' }, 1), old('phone', { browser: 'chromium', os: 'android', axes: 4 }, 6), old('guess', { axes: 6 }, 3, false),
  ]);
  assert.deepEqual(layouts, [{ ...usb, names: ['1234:abcd', 'Pad'] }]);
  assert.deepEqual(mappings.map((m) => [m.id, m.when, m.channels.map((c) => c.channel)]), [
    ['pad/usb/chrome', { axes: 2, buttons: 8 }, [0, 1]],
    ['pad/usb/firefox', { ...win, browser: 'gecko', axes: 2, buttons: 8 }, [5]],
    ['pad/usb/phone', { browser: 'chromium', os: 'android', axes: 4, buttons: 8 }, [0, 6]],
  ]);
});

test('what was never tried stays for the browsers it names, and a WebXR one for WebXR', () => {
  const kept = (l: ReturnType<typeof old>) => movedLayouts([usb], [l]).mappings.map((m) => m.when);
  assert.deepEqual(kept(old('chrome', { ...win, browser: 'chromium' }, 1, false)), [{ ...win, browser: 'chromium', axes: 2, buttons: 8 }]);
  assert.deepEqual(kept(old('quest', { platform: 'webxr' }, 1)), [{ platform: 'webxr', axes: 2, buttons: 8 }]);
});

test('a database is moved once, on its first read, and what is written later is left alone', async () => {
  const db = sqliteD1();
  const input = (id: string) => ({ id: `pad/${id}`, modelId: 'pad', label: id, kind: 'button', actions: [], order: 1, ...meta });
  const put = (kind: string, value: { id: string }) => db.raw.prepare('INSERT INTO controller_records VALUES (?, ?, ?, 1)').run(kind, value.id, JSON.stringify(value));
  put('model', { id: 'pad', name: 'Pad', type: 'gamepad', ...meta } as never);
  for (const i of ['a', 'b']) put('input', input(i));
  put('connection', usb);
  put('layout', old('chrome', { ...win, browser: 'chromium' }, 1));
  put('layout', old('firefox', { ...win, browser: 'gecko' }, 5));
  const store = d1ControllerStore(db);
  const kinds = () => db.raw.prepare('SELECT kind, id FROM controller_records ORDER BY kind, id').all().map((r) => `${r.kind} ${r.id}`);

  const moved = await store.all();
  assert.ok(validateDb(moved).ok);
  assert.deepEqual(layoutProblems(moved), []);
  const now = ['input pad/a', 'input pad/b', 'layout pad/usb', 'mapping pad/usb/chrome', 'mapping pad/usb/firefox', 'model pad'];
  assert.deepEqual(kinds(), now);

  await store.put([{ kind: 'layout', value: { ...moved.layouts[0], notes: 'mine' } }]);
  const again = await store.all();
  assert.equal(again.layouts[0].notes, 'mine');
  assert.deepEqual(again.mappings, moved.mappings);
  assert.deepEqual(kinds(), now);
});
