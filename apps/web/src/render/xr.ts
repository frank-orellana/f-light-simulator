// The VR test (TODO.md, Platforms: "Quest 3 immersive VR"; docs/CONTROLLER_DB.md, "Quest 3
// remotes"): immersive VR from the current camera, no UI but a board of the remotes' raw
// channels to check them against the xr-standard mapping. The game's VR test (dev only,
// ?xr=1) flies with the remotes; the controller manager's VR check (apps/tools/controller) records
// them. Needs a secure page: https, or localhost through `adb reverse`.
import { WebXRDefaultExperience } from '@babylonjs/core/XR/webXRDefaultExperience';
import type { Scene } from '@babylonjs/core/scene';
import type { XrRemote } from '../input/xrRead';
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
 * Enters immersive VR where the current camera is and returns the session; onEnd runs when it
 * ends (the headset's menu, or exit()). The board shows remotes(session) each frame.
 * recentre(): the headset's view back to that camera's place and direction, from where the
 * player's head is now (the game's Reset view).
 */
export async function enterVr(
  scene: Scene, remotes: (session: XRSession) => XrRemote[], onEnd: () => void, onFrame?: (remotes: XrRemote[]) => void,
): Promise<{ session: XRSession; exit(): Promise<void>; recentre(): void }> {
  const xr = await WebXRDefaultExperience.CreateAsync(scene, {
    disableDefaultUI: true, disableTeleportation: true, disablePointerSelection: true,
    disableNearInteraction: true, disableHandTracking: true,
  });
  const from = scene.activeCamera;
  await xr.baseExperience.enterXRAsync('immersive-vr', 'local-floor');
  if (from) xr.baseExperience.camera.setTransformationFromNonVRCamera(from, true);
  const session = xr.baseExperience.sessionManager.session;
  const board = createXrBoard(scene, xr.baseExperience.camera, () => remotes(session), onFrame);
  session.addEventListener('end', () => { board.dispose(); xr.dispose(); onEnd(); }, { once: true });
  return {
    session,
    exit: () => xr.baseExperience.exitXRAsync(),
    recentre() {
      if (from && !from.isDisposed()) xr.baseExperience.camera.setTransformationFromNonVRCamera(from, true);
    },
  };
}
