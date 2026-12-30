// FXAA: jagged edges found in the finished picture and smoothed, in one pass, where MSAA draws every edge with 4
// samples a pixel, which the woods, nothing but edges, pay for dearly (docs/PERFORMANCE.md, "Antialiasing over the
// woods"). It also smooths cut-out leaves, which MSAA leaves jagged, and blurs the thinnest lines a little.
import '@babylonjs/core/Engines/Extensions/engine.renderTarget';
import '@babylonjs/core/PostProcesses/postProcessManager';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { FxaaPostProcess } from '@babylonjs/core/PostProcesses/fxaaPostProcess';
import type { Scene } from '@babylonjs/core/scene';

export function createFxaa(scene: Scene) {
  let on: Camera | undefined, pass: FxaaPostProcess | undefined;
  return {
    /** The camera whose picture is smoothed, or none: may be called every frame. */
    update(camera: Camera | undefined) {
      if (camera === on) return;
      if (on) pass?.dispose(on);
      on = camera;
      pass = camera && new FxaaPostProcess('fxaa', 1, camera, undefined, scene.getEngine() as Engine);
    },
  };
}
