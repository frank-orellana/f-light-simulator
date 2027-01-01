// The desktop app minimised: its API is at the app's own address, which sendBeacon refuses, so a report goes as any request.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  resolve: (id, context, next) => next(/^\.\/\w+$/.test(id) && !context.parentURL?.includes('node_modules') ? `${id}.ts` : id, context),
  load: (url, context, next) => {
    const file = next(url, context);
    return url.includes('/src/platform/') ? { ...file, source: `import.meta.env = { MODE: 'desktop', VITE_API_URL: '/api' };${String(file.source)}` } : file;
  },
});

test('a hidden page reports by the beacon where that can send, else by a request', async () => {
  const page = Object.assign(new EventTarget(), { hidden: true }), kept = new Map<string, string>(), sent: string[] = [];
  Object.assign(globalThis, {
    __APP_VERSION__: 'test', document: page, location: new URL('app://game/'), addEventListener() {}, removeEventListener() {},
    localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } },
    fetch: (url: string) => { sent.push(`request ${url}`); return Promise.resolve(new Response()); },
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    onLine: true, userAgent: '', sendBeacon: (url: string) => {
      if (!location.protocol.startsWith('http')) throw new TypeError('Beacons are only supported over HTTP(S).');
      sent.push(`beacon ${url}`);
      return true;
    },
  } });
  const { setTelemetryEnabled, track } = await import('../src/platform/telemetry.ts');
  const report = () => {
    track({ type: 'error', level: 'error', code: 'test', message: 'broke' } as Parameters<typeof track>[0]);
    page.dispatchEvent(new Event('visibilitychange'));
  };
  setTelemetryEnabled(true);
  try {
    report();
    Object.assign(globalThis, { location: new URL('https://example.test/') });
    report();
  } finally {
    setTelemetryEnabled(false); // its timer
  }
  assert.deepEqual(sent, ['request /api/v1/events', 'beacon /api/v1/events']);
});
