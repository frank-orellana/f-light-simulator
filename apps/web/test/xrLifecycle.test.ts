import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

/** enterVr of xr.ts, with this in place of Babylon's experience. */
function enterWith(xr: object, headStartEnds: () => void = () => {}) {
  const source = readFileSync(new URL('../src/render/xr.ts', import.meta.url), 'utf8');
  const js = transformSync(source, { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  const module: { exports: { enterVr?: (scene: object, remotes: null, onEnd: () => void) => Promise<{ session: EventTarget }> } } = { exports: {} };
  runInNewContext(js, {
    module,
    require: (id: string) => {
      if (id.includes('webXRDefaultExperience')) return { WebXRDefaultExperience: { CreateAsync: async () => xr } };
      if (id.includes('webXRManagedOutputCanvas')) return { WebXRManagedOutputCanvasOptions: { GetDefaults: () => ({ canvasOptions: {} }) } };
      if (id === './multiview') return { drawEyesTogether() {}, leaveLoadingView() {} };
      if (id === './headStart') return { giveHeadStart: () => headStartEnds };
      if (id === './xrBoard') return { createXrBoard() { assert.fail('No board before entry succeeds'); } };
      throw new Error('Unexpected import ' + id);
    },
  });
  return (onEnd: () => void) => module.exports.enterVr!({ activeCamera: null, getEngine: () => ({}) }, null, onEnd);
}

test('failed VR entry releases the experience and preserves the rejection', async () => {
  const rejection = new Error('Headset declined the session');
  let disposed = 0;
  const enter = enterWith({ dispose() { disposed++; }, baseExperience: { async enterXRAsync() { throw rejection; } } });
  await assert.rejects(enter(() => assert.fail('No session ended')), error => error === rejection);
  assert.equal(disposed, 1);
});

test("leaving VR ends the browser's head start and keeps the scene's render targets, which each eye's camera would dispose of", async () => {
  const kept = { disposed: false }, eyes = [0, 1].map(() => ({ customRenderTargets: [kept] }));
  let ended = 0, headStarts = 1;
  const enter = enterWith({
    dispose() { for (const eye of eyes) for (const target of eye.customRenderTargets) target.disposed = true; },
    baseExperience: { async enterXRAsync() {}, camera: { rigCameras: eyes }, sessionManager: { session: new EventTarget() } },
  }, () => { headStarts--; });
  (await enter(() => ended++)).session.dispatchEvent(new Event('end'));
  assert.deepEqual([kept.disposed, ended, headStarts], [false, 1, 0]);
});
