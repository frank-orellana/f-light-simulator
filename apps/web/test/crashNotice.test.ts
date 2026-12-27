import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// In the game Vite gives import.meta.env and finds modules without .ts. Each app started here is a fresh copy of errors.ts.
registerHooks({
  resolve: (id, context, next) => {
    if (/^\.\/(bugLog|telemetry)$/.test(id)) return { url: 'data:text/javascript,export const logLine = () => {}, reportError = (e) => globalThis.reported.push(e);', shortCircuit: true };
    return next(id, context);
  },
  load: (url, context, next) => {
    const file = next(url, context), mode = /errors\.ts\?(\w+)/.exec(url)?.[1];
    return mode ? { ...file, source: `import.meta.env = { MODE: '${mode}' };${file.source}` } : file;
  },
});

const stored = new Map<string, string>();
const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } };
const page = new EventTarget(), reported: { code: string }[] = [];
Object.assign(globalThis, {
  localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, reported, window: globalThis,
  document: Object.assign(new EventTarget(), { hidden: false }), addEventListener: page.addEventListener.bind(page), setInterval: () => 0,
});
let run = 0;
/** Starts this version of the game, the last page having died on screen 8 hours ago; whether it says so. */
async function startAfterDeath(mode: 'android' | 'production', version: string) {
  Object.assign(globalThis, { __APP_VERSION__: version });
  stored.set('f-light.alive', JSON.stringify({ old: Date.now() - 8 * 3600e3 }));
  reported.length = 0;
  const { installErrorReporting } = await import(`../src/platform/errors.ts?${mode}${++run}`.replace(/(\d+)$/, '&n=$1'));
  installErrorReporting({ config: {} } as never);
  return reported.some((e) => e.code === 'crash');
}

test('an app replaced by another version did not crash; the same version, or a web page, did', async () => {
  stored.set('f-light.version', '1');
  assert.equal(await startAfterDeath('android', '2'), false);
  assert.equal(await startAfterDeath('android', '2'), true);
  assert.equal(await startAfterDeath('production', '3'), true);
});
