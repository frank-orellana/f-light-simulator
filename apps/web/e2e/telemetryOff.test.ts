// pnpm --filter @f-light/web exec node --test e2e/telemetryOff.test.ts (pnpm check runs it)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

test('usage reports turned off: what waited is dropped and nothing more is sent', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'f-light-telemetry-test-'));
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false }, logLevel: 'warn',
    cacheDir, optimizeDeps: { noDiscovery: true, include: [] },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api'), __APP_VERSION__: JSON.stringify('test') },
  });
  try {
    const values = new Map<string, string>(), sent: string[] = [], page = new EventTarget();
    Object.assign(globalThis, {
      location: { search: '' },
      document: Object.assign(new EventTarget(), { hidden: false }),
      addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
      localStorage: {
        getItem: (k: string) => values.get(k) ?? null,
        setItem: (k: string, v: string) => values.set(k, v),
        removeItem: (k: string) => values.delete(k),
      },
      fetch: async (url: string) => { sent.push(url); return new Response(); },
    });
    const { setTelemetryEnabled, track, telemetryInstallId } = await vite.ssrLoadModule('/src/platform/telemetry.ts');
    const waits = () => track({ type: 'error', level: 'warning', code: 'test', message: 'waits' });
    setTelemetryEnabled(true);
    waits();
    page.dispatchEvent(new Event('pagehide'));
    assert.equal(sent.length, 1, 'on, a page that goes sends what waits');
    waits();
    values.set('f-light.telemetry-outbox', '[{"events":[]}]');
    setTelemetryEnabled(false);
    waits();
    page.dispatchEvent(new Event('pagehide'));
    assert.equal(sent.length, 1);
    assert.equal(values.get('f-light.telemetry-outbox'), '[]');
    assert.equal(telemetryInstallId(), null);
  } finally {
    await vite.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
});
