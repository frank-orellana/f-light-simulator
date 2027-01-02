// The tool's controllers are read on after an error: one in what a button does, and one in reading them.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createRenderer } from 'vue';

const web = new URL('../../../web/src/', import.meta.url);
registerHooks({ resolve: (id, context, next) => next(id.startsWith('@web/') ? new URL(`${id.slice(5)}.ts`, web).href : id, context) });
let frame: ((now: number) => void) | undefined, pads: unknown[] = [];
const told: string[] = [];
Object.assign(globalThis, {
  requestAnimationFrame: (next: typeof frame) => { frame = next; return 1; }, cancelAnimationFrame() { frame = undefined; }, reportError: (error: unknown) => told.push(String(error)),
});
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { useLivePads } = await import('../src/livePads.ts');

const pad = (down: number[]) => ({
  id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, mapping: 'standard', axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })),
});
const show = (now: unknown[]) => { pads = now; const next = frame; frame = undefined; next?.(0); };
/** A component on no page. */
const { createApp } = createRenderer<object, object>({
  patchProp() {}, insert() {}, remove() {}, createElement: () => ({}), createText: () => ({}), createComment: () => ({}), setText() {}, setElementText() {}, parentNode: () => null, nextSibling: () => null,
});

test('an error in what B does, or in reading a controller, is told once and the next frames come', () => {
  let pressed = 0, live!: ReturnType<typeof useLivePads>;
  const app = createApp({ setup() { live = useLivePads({ paused: new Set(), shown: null, back() { pressed++; if (pressed === 1) throw new Error('no way back'); } }); return () => null; } });
  app.mount({});
  show([pad([])]);
  for (let i = 0; i < 5; i++) show([pad([1])]); // held: one press, though it failed
  assert.deepEqual([pressed, told], [1, ['Error: no way back']]);
  for (let i = 0; i < 5; i++) show([Object.defineProperty(pad([]), 'axes', { get() { throw new Error('gone'); } })]);
  assert.deepEqual(told, ['Error: no way back', 'Error: gone']);
  show([pad([])]);
  show([pad([1])]);
  assert.equal(pressed, 2);
  assert.equal(live.values.value.get(0)?.length, 21);
  app.unmount();
  assert.equal(frame, undefined, 'it ends with the page');
});
