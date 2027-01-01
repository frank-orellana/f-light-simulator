// The render guard (src/dev/renderGuard.ts) on real Vue components, with no page: nodes are plain
// objects and the clock is the test's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue';
import { installRenderGuard, type RenderReport } from '../src/dev/renderGuard.ts';

interface Item { nodeName: string; children: Item[]; parent?: Item }
const node = (nodeName: string): Item => ({ nodeName, children: [] });
const { createApp } = createRenderer<Item, Item>({
  createElement: node, createText: () => node('#text'), createComment: () => node('#comment'),
  setText() {}, setElementText() {}, patchProp() {},
  insert(child, parent) { child.parent = parent; parent.children.push(child); },
  remove() {}, parentNode: (n) => n.parent ?? null, nextSibling: () => null,
});

/** Mounts a component that shows a number changing `rate` times a second; the reports after 4 s. */
async function watch(rate: number, options: object = {}) {
  let t = 0;
  const value = ref(0), reports: RenderReport[] = [];
  const app = createApp(defineComponent({ name: 'Page', ...options, render: () => h('p', value.value) }));
  installRenderGuard(app, { now: () => t, report: (r) => { reports.push(r); } });
  app.mount(node('root'));
  for (let i = 0; i < 4 * rate; i++) { t += 1000 / rate; value.value++; await nextTick(); }
  app.unmount();
  return reports;
}

test('names a component that renders every frame, once, with what set it off', async () => {
  const reports = await watch(60);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].component, 'Page');
  assert.equal(reports[0].cause, 'value');
  assert.ok(reports[0].perSecond > 50 && reports[0].perSecond < 65, String(reports[0].perSecond));
});

test('says nothing of a clock, nor of a component meant to be live', async () => {
  assert.deepEqual(await watch(10), []);
  assert.deepEqual(await watch(60, { live: true }), []);
});

test('says nothing of settings changed one after another, each answered by a render; but still names what also renders every frame', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window'), page = new EventTarget();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: page });
  try {
    for (const frames of [0, 3]) {
      let t = 0;
      const graphics = ref(0), clock = ref(0), reports: RenderReport[] = [];
      const app = createApp(defineComponent({ name: 'SettingsScreen', render: () => h('p', graphics.value + clock.value) }));
      installRenderGuard(app, { now: () => t, report: (r) => { reports.push(r); } });
      app.mount(node('root'));
      // The 37 controls of its three tabs and the tabs themselves, one each 60 ms: 16 or 17 a second for 2.4 s.
      for (let i = 0; i < 40; i++) {
        t += 60;
        page.dispatchEvent(new Event(i % 3 ? 'click' : 'input'));
        graphics.value++;
        await nextTick();
        await new Promise((next) => { setTimeout(next); });
        for (let k = 0; k < frames; k++) { clock.value++; await nextTick(); }
      }
      app.unmount();
      assert.equal(reports.length, frames ? 1 : 0, `${frames} more renders each time: ${JSON.stringify(reports)}`);
    }
  } finally { if (before) Object.defineProperty(globalThis, 'window', before); else Reflect.deleteProperty(globalThis, 'window'); }
});
