// FPV goggles and phone headsets fed this screen (core settings GogglesView; DECISIONS.md,
// "Multiple simultaneous views"): the main camera's view drawn twice side by side, by two
// cameras that follow it, each in half the screen. Duplicate: both where the main camera is.
// Stereo: the eyes EYE_SEPARATION apart, looking the same way (parallel, as the lenses expect).
// The main camera is not drawn meanwhile; what reads it (the OSD's markers) still can. The
// caller turns the radio screen's pass off meanwhile, as in VR, and the goggles off in VR,
// which has two views of its own.
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { GogglesView } from '@f-light/core/settings';

/** Between the stereo eyes, m: small, as on an FPV stereo camera, so what is near still fuses. */
export const EYE_SEPARATION = 0.035;

export function createGoggles(scene: Scene, main: Camera) {
  // Left, then right; neither made the scene's active camera.
  const eyes = [0, 1].map((i) => {
    const eye = new TargetCamera(`goggles${i}`, Vector3.Zero(), scene, false);
    const turn = eye.rotationQuaternion = new Quaternion();
    eye.updateUpVectorFromRotation = true;
    eye.viewport = new Viewport(i * 0.5, 0, 0.5, 1);
    return { eye, turn };
  });
  const cameras = eyes.map(({ eye }) => eye);
  const ours = (camera: Camera | null) => !!camera && (cameras as Camera[]).includes(camera);
  const across = Vector3.Right(), right = new Vector3();
  let shown = false;

  return {
    /** Each frame, once the main camera is placed and before drawing: the goggles' view, or none. */
    update(view: GogglesView) {
      if (view === 'off') {
        if (!shown) return;
        shown = false;
        // Left alone if another camera has taken over meanwhile (VR, the free camera, the radio's).
        if (scene.activeCameras?.some(ours)) scene.activeCameras = [];
        if (ours(scene.activeCamera)) scene.activeCamera = main;
        return;
      }
      shown = true;
      if (scene.activeCameras?.length !== 2 || !ours(scene.activeCameras[0])) scene.activeCameras = [...cameras];
      main.getViewMatrix(true); // where it is this frame
      const rotation = main.absoluteRotation, apart = view === 'stereo' ? EYE_SEPARATION / 2 : 0;
      across.rotateByQuaternionToRef(rotation, right);
      eyes.forEach(({ eye, turn }, i) => {
        right.scaleAndAddToRef(i ? apart : -apart, eye.position.copyFrom(main.globalPosition));
        turn.copyFrom(rotation);
        eye.fov = main.fov;
        eye.fovMode = main.fovMode;
        eye.minZ = main.minZ;
        eye.maxZ = main.maxZ;
        eye.layerMask = main.layerMask;
      });
    },
    dispose() {
      for (const eye of cameras) eye.dispose();
    },
  };
}
