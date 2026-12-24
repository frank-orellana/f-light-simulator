// Both eyes of a headset drawn in one pass (OVR_multiview2): each mesh is sent to the GPU once,
// not once per eye (docs/PERFORMANCE.md, "VR: both eyes in one pass").
//
// Babylon 9.40 has it, but not with a floating origin (scene.ts, useLargeWorldRendering): meshes
// are placed from the head, and only the left eye's matrix is moved to match, as if that eye were
// at the head's centre. The right eye then draws from somewhere else on the map. Here both
// are moved in full, so each eye is where it is.
import '@babylonjs/core/Engines/Extensions/engine.multiview';
import '@babylonjs/core/XR/features/WebXRLayers';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { FloatingOriginCurrentScene, GetFullOffsetViewProjectionToRef } from '@babylonjs/core/Materials/floatingOriginMatrixOverrides';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { WebXRFeaturesManager } from '@babylonjs/core/XR/webXRFeaturesManager';
import { WebXRFeatureName } from '@babylonjs/core/XR/webXRFeaturesManager';

/** Babylon's own, which its types leave out. */
interface MultiviewScene {
  _updateMultiviewUbo(viewR?: Matrix, projectionR?: Matrix): void;
  _multiviewSceneUbo: UniformBuffer | null;
  _transformMatrixR: Matrix;
}

const proto = Scene.prototype as unknown as MultiviewScene;
const update = proto._updateMultiviewUbo;
const right = new Matrix();
proto._updateMultiviewUbo = function (this: Scene & MultiviewScene, viewR, projectionR) {
  if (!this.floatingOriginMode) return update.call(this, viewR, projectionR);
  const { eyeAtCamera } = FloatingOriginCurrentScene;
  FloatingOriginCurrentScene.eyeAtCamera = false; // the left eye's matrices, moved in full
  update.call(this, viewR, projectionR);
  FloatingOriginCurrentScene.eyeAtCamera = eyeAtCamera;
  if (!viewR || !projectionR) return;
  GetFullOffsetViewProjectionToRef(this.floatingOriginOffset, viewR, projectionR, right);
  this._transformMatrixR.copyFrom(right); // read by materials of our own shaders
  this._multiviewSceneUbo?.updateMatrix('viewProjectionR', this._transformMatrixR);
};

/** Asks for both eyes in one pass, before entering VR: only where edges stay smooth in it (the Quest's browser). */
export function drawEyesTogether(engine: AbstractEngine, features: WebXRFeaturesManager, pixels: number): void {
  const { multiview, oculusMultiview } = engine.getCaps();
  if (!multiview || !oculusMultiview) return;
  features.enableFeature(WebXRFeatureName.LAYERS, 'latest', {
    preferMultiviewOnInit: true, projectionLayerInit: { scaleFactor: pixels },
  }, true, false);
}
