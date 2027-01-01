// A frame that throws: the next is drawn all the same, on the screen and in a headset. On Babylon's engine that draws nothing.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import { drawFrames, renderScene } from '../src/render/frames.ts';

let next: ((now: number) => void) | undefined, told: unknown[] = [], now = 0;
Object.assign(globalThis, {
  window: globalThis, requestAnimationFrame: (frame: typeof next) => { next = frame; return 1; }, cancelAnimationFrame() { next = undefined; },
  reportError: (error: unknown) => told.push(error),
});
performance.now = () => now;
/** The browser shows a frame: false if the game asked for none. */
function show() {
  const frame = next;
  next = undefined;
  now += 16;
  frame?.(now);
  return !!frame;
}
const made = () => {
  const scene = new Scene(new NullEngine({ renderWidth: 32, renderHeight: 32, textureSize: 32, deterministicLockstep: false, lockstepMaxSteps: 1 }));
  return { scene, camera: new FreeCamera('eyes', Vector3.Zero(), scene) };
};
beforeEach(() => { told = []; next = undefined; });

test('one frame throws: it is told, and the next is drawn', () => {
  const { scene } = made();
  let asked = 0, drawn = 0, ended = 0;
  scene.getEngine().onEndFrameObservable.add(() => { ended++; });
  drawFrames(scene, () => { if (++asked === 2) throw new Error('one'); drawn++; }, () => assert.fail('only one failed'));
  for (let i = 0; i < 400; i++) assert.ok(show(), `no frame ${i}`);
  assert.deepEqual([asked, drawn, ended, told.length], [400, 399, 400, 1]);
});

test('every frame throws: one report, and word of it once, after some seconds', async () => {
  const { scene } = made();
  let word = 0, at = 0;
  const from = now;
  drawFrames(scene, () => { throw new Error(`at ${now}`); }, () => { word++; at = now - from; });
  await undefined; // the calls that led to each are then the same
  for (let i = 0; i < 600; i++) {
    assert.ok(show());
    await undefined; // what a frame leaves for after it
  }
  assert.deepEqual([told.length, word], [1, 1]);
  assert.ok(at > 2900 && at < 3200, `after ${at} ms`);
});

test('frames left out by a frame-rate limit do not count as drawn, those between failures do', async () => {
  const count = async (between: boolean) => {
    const { scene } = made();
    let word = 0, i = 0;
    drawFrames(scene, () => { if (i++ % 2) return between; throw new Error('every other'); }, () => { word++; });
    for (let n = 0; n < 600; n++) show();
    await undefined;
    return word;
  };
  assert.deepEqual([await count(false), await count(true)], [1, 0]);
});

test('what throws around the drawing stops no frame either: a listener, and a headset before its picture', () => {
  const { scene } = made(), engine = scene.getEngine();
  let drawn = 0, asked = 0;
  const bad = engine.onBeginFrameObservable.add(() => { throw new Error('listener'); });
  drawFrames(scene, () => { drawn++; });
  show();
  assert.equal(told.length, 1);
  bad.remove();
  assert.ok(show());
  assert.equal(drawn, 1);
  // As Babylon's WebXRSessionManager.runXRRenderLoop.
  engine.customAnimationFrameRequester = {
    requestAnimationFrame: (frame: typeof next) => { next = frame; return 2; },
    renderFunction: () => { if (++asked === 2) throw new Error('pose'); (engine as unknown as { _renderLoop(): void })._renderLoop(); },
  };
  show(); // the last one of the screen asks for the headset's first
  for (let i = 0; i < 4; i++) assert.ok(show(), `no frame ${i} in the headset`);
  assert.deepEqual([asked, drawn, told.length], [4, 5, 2]);
});

test('stopped by what threw, it stays stopped', () => {
  const { scene } = made();
  drawFrames(scene, () => { scene.getEngine().stopRenderLoop(); throw new Error('and gone'); });
  show();
  assert.equal(next, undefined);
});

test('cut off in a picture of its own, the scene has its camera and matrices back, and a picture drawn once is drawn again', () => {
  const { scene, camera } = made(), insides = scene as unknown as Record<string, unknown>;
  const other = new FreeCamera('sun', Vector3.Up(), scene), map = new RenderTargetTexture('map', 16, scene);
  scene.activeCamera = camera;
  map.activeCamera = other;
  map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  map.renderList = [];
  scene.customRenderTargets.push(map);
  let fail = true, whole = 0;
  map.onBeforeRenderObservable.add(() => { if (fail) throw new Error('map'); });
  map.onAfterRenderObservable.add(() => { whole++; });
  const uniforms = scene.getSceneUniformBuffer();
  assert.throws(() => renderScene(scene), /map/);
  assert.equal(scene.activeCamera, camera);
  assert.equal(scene.getSceneUniformBuffer(), uniforms);
  assert.equal(insides._intermediateRendering, false);
  fail = false;
  renderScene(scene);
  renderScene(scene);
  assert.equal(whole, 1);
});
