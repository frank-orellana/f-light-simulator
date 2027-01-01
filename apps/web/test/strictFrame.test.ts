// The game in another site's page whose browser refuses it saves (even to name localStorage is an error) and controllers.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { defaultProfile } from '@f-light/core/profile';

const js = (source: string) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
registerHooks({ resolve: (id, context, next) => {
  if (/\/(platform\/)?telemetry$/.test(id)) return js('export const track = () => {}, reportError = () => {};');
  if (/\/(platform\/)?(api|account|androidApp|desktop|devServer|errors|under13)$/.test(id)) {
    return js('export const API = undefined, swapAppSignIn = async () => ({}), inAndroidApp = false, onSignInReturn = () => {}, openSignIn = () => {}, desktop = () => undefined, atComputer = (url) => url, reportAsyncError = () => {}, under13 = { value: false };');
  }
  if (/\/ui\/controllerName$/.test(id)) return js('export const defaultControllerName = () => "", knownModelName = () => "";');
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

test('controllers that may not be read are none, and are asked for once, not every frame', async () => {
  let asked = 0;
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => { asked++; return refuse(); } });
  const { useGamepad } = await import('../src/input/gamepad.ts');
  const { source } = useGamepad({ value: defaultProfile() } as never, () => ({ airplane: null, running: true, rate: 1, sprung: false }));
  for (let frame = 0; frame < 3; frame++) assert.equal(source.read(0.016), null);
  assert.equal(asked, 1);
});
