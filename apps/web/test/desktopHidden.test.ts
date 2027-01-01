// The desktop app's window, minimised: the page says it is hidden, as a browser's does, and is itself again when it is back.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  resolve: (id, context, next) => next(id === './errors' ? 'data:text/javascript,export const reportAsyncError = (e) => { throw e; };' : id, context),
  load: (url, context, next) => {
    const file = next(url, context);
    return url.endsWith('/platform/background.ts') ? { ...file, source: `import.meta.env = { MODE: 'desktop' };${String(file.source)}` } : file;
  },
});

/** The page's own answers, which stay "in view": the frames go on for the controllers. */
class Page extends EventTarget {
  get hidden() { return false; }
  get visibilityState() { return 'visible'; }
}

test('a minimised window pauses the flight and is hidden to all who ask; each change is told once', async () => {
  const page = new Page(), does = async () => {};
  let tell!: (hidden: boolean) => void;
  Object.assign(globalThis, {
    document: page,
    fLightDesktop: { version: 1, steam: false, session: { load: does, save: does, clear: does }, signIn: { open: does, onReturn: does }, window: { onHidden: (heard: typeof tell) => { tell = heard; } } },
  });
  const [{ followWindow }, { onBackground }] = await Promise.all([import('../src/platform/desktop.ts'), import('../src/platform/background.ts')]);
  const said: string[] = [];
  let pauses = 0;
  followWindow();
  page.addEventListener('visibilitychange', () => { said.push(`${page.hidden} ${page.visibilityState}`); });
  const stop = onBackground(() => { pauses++; });
  for (const hidden of [false, true, true, false, false, true, false]) tell(hidden); // minimised and hidden are two events
  assert.deepEqual(said, ['true hidden', 'false visible', 'true hidden', 'false visible']);
  assert.equal(pauses, 2);
  assert.deepEqual(Object.getOwnPropertyNames(page), []); // the page's own again
  stop();
});
