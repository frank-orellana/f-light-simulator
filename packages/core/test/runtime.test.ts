import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runtimeFrom, isRuntime } from '../src/runtime.ts';
import { validateBatch } from '../src/telemetry.ts';

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const ELECTRON_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) f-light/0.2.0 Chrome/142.0.7444.59 Electron/39.2.3 Safari/537.36';
const ANDROID_WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; SM-S928U Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const QUEST = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.1.0 Chrome/140.0.0.0 VR Safari/537.36';

test('a browser page is web; the Quest browser and WebXR keep their own names', () => {
  assert.equal(runtimeFrom(CHROME_WIN), 'web');
  assert.equal(runtimeFrom(ANDROID_WEBVIEW, { native: 'web' }), 'web');
  assert.equal(runtimeFrom(QUEST), 'quest-browser');
  assert.equal(runtimeFrom(QUEST, { xr: true }), 'webxr');
});

test('the desktop app is electron, and steam when its Steam build says so', () => {
  assert.equal(runtimeFrom(ELECTRON_WIN), 'electron');
  assert.equal(runtimeFrom(ELECTRON_WIN, { steam: true }), 'steam');
  assert.equal(runtimeFrom(CHROME_WIN, { steam: true }), 'web');
});

test('the phone apps come from Capacitor, whatever their WebView claims', () => {
  assert.equal(runtimeFrom(ANDROID_WEBVIEW, { native: 'android' }), 'android-app');
  assert.equal(runtimeFrom(IPHONE, { native: 'ios' }), 'ios-app');
});

test('batches keep a known runtime and drop an unknown one', () => {
  const base = { v: 1, installId: '3f2c1a9e-8b7d-4c6e-9f10-112233445566', appVersion: '0.2.0',
    events: [{ type: 'error', at: 1, level: 'error', code: 'x', message: 'y' }] };
  const known = validateBatch({ ...base, runtime: 'android-app' });
  assert.ok(known.ok && known.batch.runtime === 'android-app');
  const unknown = validateBatch({ ...base, runtime: 'toaster' });
  assert.ok(unknown.ok && !('runtime' in unknown.batch));
  const none = validateBatch(base);
  assert.ok(none.ok && !('runtime' in none.batch));
  assert.equal(isRuntime('web'), true);
  assert.equal(isRuntime(3), false);
});

test('the desktop preload API is read only in its known shape', async () => {
  const { desktopBridgeFrom } = await import('../src/runtime.ts');
  const does = async () => {};
  const session = { load: does, save: does, clear: does }, signIn = { open: does, onReturn: does }, window = { onHidden: does };
  assert.deepEqual(desktopBridgeFrom({ version: 1, steam: true, session, signIn, window }), { version: 1, steam: true, session, signIn, window });
  assert.deepEqual(desktopBridgeFrom({ version: 1, steam: false, session, signIn, window, extra: 1 }), { version: 1, steam: false, session, signIn, window });
  for (const v of [
    undefined, null, 'steam', { version: 2, steam: true, session, signIn, window }, { version: 1, steam: 'yes', session, signIn, window }, { version: 1, steam: true, session, signIn },
    { steam: true, session, signIn, window }, { version: 1, steam: true }, { version: 1, steam: true, session: { ...session, load: 1 }, signIn, window },
  ])
    assert.equal(desktopBridgeFrom(v), undefined);
});
