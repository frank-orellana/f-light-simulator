// The VR check (docs/CONTROLLER_DB.md, "Quest 3 remotes"): a plain scene, immersive VR and the
// game's channel board (@web/render/xr), recording what each remote sent (xrRecord) for the
// Seen in VR card. Kept in this app because a browser keeps that record per address.
import { Engine } from '@babylonjs/core/Engines/engine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import { readXrRemotes } from '@web/input/xrRead';
import { enterVr } from '@web/render/xr';
import { recordXr } from './xrRecord';

/** Enters VR over a plain floor; onEnd runs once the session ends and the scene is gone. */
export async function startVrCheck(canvas: HTMLCanvasElement, onEnd: () => void) {
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  scene.activeCamera = new FreeCamera('eyes', new Vector3(0, 1.6, 0), scene);
  new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  CreateGround('floor', { width: 20, height: 20 }, scene);
  engine.runRenderLoop(() => scene.render());
  const close = () => { engine.stopRenderLoop(); scene.dispose(); engine.dispose(); };
  try {
    await enterVr(scene, readXrRemotes, () => { close(); onEnd(); }, recordXr);
  } catch (e) {
    close();
    throw e;
  }
}
