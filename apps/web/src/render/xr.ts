// The VR test (TODO.md, Platforms: "Quest 3 immersive VR"; docs/CONTROLLER_DB.md, "Quest 3
// remotes"): immersive VR from the Ground view's eyes, flying with the hand remotes, no UI
// but a board of the remotes' raw channels to check them against the xr-standard mapping.
// Dev only (?xr=1). Needs a secure page: https, or localhost through `adb reverse`.
import { WebXRDefaultExperience } from '@babylonjs/core/XR/webXRDefaultExperience';
import type { Scene } from '@babylonjs/core/scene';
import { createXrBoard } from './xrBoard';

/** Whether this browser can enter immersive VR. */
export async function canEnterVr(): Promise<boolean> {
  try {
    return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr');
  } catch {
    return false;
  }
}

/**
 * Enters immersive VR where the current camera is (the Ground view's eyes) and returns the
 * session; onEnd runs when it ends (the headset's menu, or exit()).
 */
export async function enterVr(scene: Scene, onEnd: () => void): Promise<{ session: XRSession; exit(): Promise<void> }> {
  const xr = await WebXRDefaultExperience.CreateAsync(scene, {
    disableDefaultUI: true, disableTeleportation: true, disablePointerSelection: true,
    disableNearInteraction: true, disableHandTracking: true,
  });
  const from = scene.activeCamera;
  await xr.baseExperience.enterXRAsync('immersive-vr', 'local-floor');
  if (from) xr.baseExperience.camera.setTransformationFromNonVRCamera(from, true);
  const board = createXrBoard(scene, xr.baseExperience.camera);
  const session = xr.baseExperience.sessionManager.session;
  session.addEventListener('end', () => { board.dispose(); xr.dispose(); onEnd(); }, { once: true });
  return { session, exit: () => xr.baseExperience.exitXRAsync() };
}
