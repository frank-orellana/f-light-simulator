// The game in another site's page whose browser refuses it saves (even to name localStorage is an error) and controllers.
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
