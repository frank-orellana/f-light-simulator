// The game in another site's page: its browser may refuse it saves (even to name localStorage is an error) and controllers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const js = (source: string) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
registerHooks({ resolve: (id, context, next) => {
  if (/\/(account|androidApp|desktop|devServer|errors|under13)$/.test(id)) {
    return js('export const swapAppSignIn = async () => ({}), inAndroidApp = false, onSignInReturn = () => {}, openSignIn = () => {}, desktop = () => undefined, atComputer = (url) => url, reportAsyncError = () => {}, under13 = { value: false };');
  }
  return next(context.parentURL?.includes('/apps/web/src/') && /^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context);
}, load: (url, context, next) => {
  const out = next(url, context);
  return url.includes('/apps/web/src/') ? { ...out, source: String(out.source).replaceAll('import.meta.env', '({ DEV: false } as any)') } : out;
} });
const refuse = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };

test('the game loads where saves are refused, and has no sign-in under way', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: refuse });
  try {
    const { cancelSignIn, signInWaiting } = await import('../src/platform/appSignIn.ts');
    cancelSignIn();
    assert.equal(signInWaiting.value, null);
  } finally { if (before) Object.defineProperty(globalThis, 'localStorage', before); }
});

test('controllers that may not be read are none, for the game and for Babylon, which asks as it makes a scene', async () => {
  const before = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: refuse });
  try {
    await import('../src/platform/refusedGamepads.ts');
    assert.deepEqual(navigator.getGamepads(), []);
    // Ahead of all else in the game's first file.
    assert.match(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'), /^import '\.\/platform\/refusedGamepads';/);
  } finally {
    if (before) Object.defineProperty(navigator, 'getGamepads', before);
    else delete (navigator as Partial<Navigator>).getGamepads;
  }
});

test('the mouse wheel over the flight leaves the page around the game where it is', async () => {
  const at = new EventTarget(), list = { scrollHeight: 900, clientHeight: 300, overflowY: 'auto' }, dial = { scrollHeight: 90, clientHeight: 90, overflowY: 'visible' };
  class View {}
  class Box { static [Symbol.hasInstance] = (one: object) => 'scrollHeight' in one; }
  const fakes: Record<string, unknown> = {
    addEventListener: at.addEventListener.bind(at), removeEventListener: at.removeEventListener.bind(at), HTMLCanvasElement: View, HTMLElement: Box,
    WheelEvent: { DOM_DELTA_LINE: 1 }, getComputedStyle: (one: object) => one, window: { parent: {} },
  };
  const before = Object.fromEntries(Object.keys(fakes).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  try {
    const { createViewGestures } = await import('../src/platform/zoom.ts');
    let flying = true, zoomed = 0;
    const gestures = createViewGestures(() => flying, (by) => { zoomed += by; }, () => {}, () => {}, () => {}, () => {});
    /** Whether the browser is kept from it. */
    const turn = (target: object, ctrlKey = false) => {
      const e = Object.assign(new Event('wheel', { cancelable: true }), { deltaY: 100, deltaMode: 0, ctrlKey });
      Object.defineProperties(e, { target: { value: target }, composedPath: { value: () => [target] } });
      at.dispatchEvent(e);
      return e.defaultPrevented;
    };
    assert.equal(turn(new View()), true);
    assert.equal(turn(dial), true);
    assert.equal(turn(list), false);
    assert.equal(turn(dial, true), true);
    assert.equal(zoomed, 0);
    assert.equal(turn(new View(), true), true); // zooms the view, as ever
    assert.equal(zoomed, 5);
    flying = false;
    assert.equal(turn(new View()), false);
    // At the game's own address only the view is kept.
    flying = true;
    const page = fakes.window as { parent: unknown };
    page.parent = page;
    assert.equal(turn(dial), false);
    gestures.dispose();
  } finally {
    for (const [name, was] of Object.entries(before)) {
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
