import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// In the game Vite gives import.meta.env and finds modules without .ts; the sound needs only these two of the platform's.
const PLATFORM = 'data:text/javascript,export const desktop = () => undefined, reportAsyncError = () => {};';
registerHooks({
  resolve: (id, context, next) => (/platform\/(desktop|errors)$/.test(id) ? { url: PLATFORM, shortCircuit: true } : next(id, context)),
  load: (url, context, next) => {
    const file = next(url, context);
    return url.endsWith('/audio/sound.ts') ? { ...file, source: `import.meta.env = { MODE: 'web' };${file.source}` } : file;
  },
});

/** Any audio node or parameter: takes every call and setting. */
const anything = (): unknown => new Proxy(function () {} as object, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : anything()), set: () => true, apply: () => anything(),
});

let state = 'suspended', call = false, asks = 0;
class FakeAudioContext {
  currentTime = 0;
  sampleRate = 8;
  get state() { return state; }
  resume() {
    asks++;
    if (call) return Promise.reject(new Error('interrupted'));
    state = 'running';
    return Promise.resolve();
  }
  suspend() { state = 'suspended'; return Promise.resolve(); }
  close() { return Promise.resolve(); }
  createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
}
for (const node of ['Gain', 'BiquadFilter', 'Oscillator', 'BufferSource', 'WaveShaper', 'DynamicsCompressor', 'ConstantSource']) {
  Object.assign(FakeAudioContext.prototype, { [`create${node}`]: anything });
}

test('after a phone call took the audio, the sound comes back, without being asked for every frame', async (t) => {
  const page = new EventTarget();
  Object.assign(globalThis, {
    AudioContext: FakeAudioContext, document: Object.assign(new EventTarget(), { hidden: false }), window: globalThis,
    addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
  });
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const { createSound } = await import('../src/audio/sound.ts');
  const sound = createSound();
  const fly = (frames: number) => {
    for (let i = 0; i < frames; i++, now += 20) sound.update({ engine: 1, engineHz: 90, wind: 0, windHz: 300, roll: 0, buffet: 0, slap: 0 } as never, false, false, 1, 0.02);
  };
  page.dispatchEvent(new Event('pointerdown'));
  fly(1);
  assert.equal(state, 'running');

  state = 'interrupted';
  call = true;
  asks = 0;
  fly(100); // 2 s
  assert.equal(state, 'interrupted');
  assert.ok(asks > 1 && asks <= 10, `asked ${asks} times in 2 s`);

  call = false;
  fly(20);
  assert.equal(state, 'running');
  sound.dispose();
});
