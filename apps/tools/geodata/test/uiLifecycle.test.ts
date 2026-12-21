import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Execute the real script setup with lifecycle hooks and browser resources supplied by the test.
function mountScript(file: string, api: object = {}) {
  const mounted: Array<() => void> = [], unmount: Array<() => void> = [];
  const timers = new Set<number>();
  let nextTimer = 0, closed = 0;
  const source = readFileSync(new URL('../src/ui/' + file, import.meta.url), 'utf8').split('<script setup lang="ts">')[1].split('</script>')[0];
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const vue = {
    ref: (value: unknown) => ({ value }), computed: (fn: () => unknown) => ({ get value() { return fn(); } }),
    onMounted: (fn: () => void) => mounted.push(fn), onBeforeUnmount: (fn: () => void) => unmount.push(fn),
  };
  const timer = () => { const id = ++nextTimer; timers.add(id); return id; };
  runInNewContext(js, {
    exports: {}, console,
    require: (id: string) => {
      if (id === 'vue') return vue;
      if (id.includes('i18n')) return { i18n: { realCurrentLang: 'en' }, t: {} };
      if (id.endsWith('/api.ts')) return { api };
      if (id.endsWith('/store.ts')) return { store: {}, loadPlaces: async () => {}, loadSources: async () => {}, checkGame: async () => {} };
      throw new Error('Unexpected import ' + id);
    },
    document: { documentElement: {} },
    EventSource: class { close() { closed++; } },
    setTimeout: timer, clearTimeout: (id: number) => timers.delete(id),
    setInterval: timer, clearInterval: (id: number) => timers.delete(id),
  });
  mounted.forEach(fn => fn());
  return { timers, unmount: () => unmount.forEach(fn => fn()), closed: () => closed };
}

test('geodata app closes its event stream and heartbeat when unmounted', () => {
  const app = mountScript('App.vue');
  assert.equal(app.timers.size, 1);
  app.unmount();
  assert.equal(app.timers.size, 0);
  assert.equal(app.closed(), 1);
});

test('a late storage job response cannot restart polling after unmount', async () => {
  let resolve!: (jobs: unknown[]) => void;
  const pending = new Promise<unknown[]>(r => { resolve = r; });
  const page = mountScript('pages/StoragePage.vue', { storage: async () => ({}), jobs: () => pending });
  page.unmount();
  resolve([{ running: true }]);
  await new Promise(r => setImmediate(r));
  assert.equal(page.timers.size, 0);
});

test('storage polling is cancelled when leaving a page with running jobs', async () => {
  const page = mountScript('pages/StoragePage.vue', { storage: async () => ({}), jobs: async () => [{ running: true }] });
  await new Promise(r => setImmediate(r));
  assert.equal(page.timers.size, 1);
  page.unmount();
  assert.equal(page.timers.size, 0);
});
