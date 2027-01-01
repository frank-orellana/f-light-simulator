import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Viewport } from '@babylonjs/core/Maths/math.viewport.js';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { Scene } from '@babylonjs/core/scene.js';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { leaveLoadingView } = await import('../src/render/multiview.ts');

test("a headset keeps its loading view until there is something to draw: its picture is not even asked for, and the camera's has both eyes", () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  Object.assign(engine, { createMultiviewRenderTargetTexture: (width: number, height: number) => engine.createRenderTargetTexture({ width, height }, false) });
  let asked = 0, waits = true;
  const own = {}, session = {
    session: { renderState: { layers: [{}] as object[] } }, onXRSessionEnded: new Observable<unknown>(),
    getRenderTargetTextureForView: () => (asked++, own), trySetViewportForView: () => (asked++, true),
  };
  leaveLoadingView(scene, session as never, () => waits);
  const frame = () => {
    const xr = session as unknown as { getRenderTargetTextureForView(view: object): { getViewCount?(): number }; trySetViewportForView(port: Viewport, view: object): boolean };
    xr.trySetViewportForView(new Viewport(0, 0, 1, 1), {});
    return xr.getRenderTargetTextureForView({});
  };
  assert.equal(frame().getViewCount?.(), 2);
  assert.equal(frame(), frame(), 'one for the whole wait');
  assert.equal(asked, 0);
  waits = false;
  assert.equal(frame(), own);
  assert.equal(asked, 2);
  waits = true;
  session.session.renderState.layers = []; // without layers what is not drawn is not shown
  assert.equal(frame(), own);
  session.onXRSessionEnded.notifyObservers(null);
  assert.equal(scene.textures.length, 0);
  engine.dispose();
});
