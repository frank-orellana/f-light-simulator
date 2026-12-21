// The VR test (TODO.md, Platforms: "Quest 3 immersive VR"; docs/CONTROLLER_DB.md, "Quest 3
// remotes"): immersive VR from the current camera. The game's VR test (dev only, ?xr=1) flies
// with the remotes; the controller manager's VR check (apps/tools/controller) shows a board of the
// remotes' raw channels, to check them against the xr-standard mapping, and records them.
// Needs a secure page: https, or localhost through `adb reverse`.
import { WebXRDefaultExperience } from '@babylonjs/core/XR/webXRDefaultExperience';
import type { WebXRCamera } from '@babylonjs/core/XR/webXRCamera';
import type { WebXRSessionManager } from '@babylonjs/core/XR/webXRSessionManager';
import type { WebXRInput } from '@babylonjs/core/XR/webXRInput';
import type { Scene } from '@babylonjs/core/scene';
import type { XrRemote } from '../input/xrRead';
import { createXrBoard } from './xrBoard';

/** Refresh rate asked of the headset, Hz. */
const VR_FRAME_RATE = 72;
/** Fixed foveation, 0 (none) to 1: fewer pixels drawn towards the lenses' edges. */
const VR_FOVEATION = 0.5;

/** Whether this browser can enter immersive VR. */
export async function canEnterVr(): Promise<boolean> {
  try {
    return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr');
  } catch {
    return false;
  }
}

/**
 * Enters immersive VR where the current camera is and returns the session and the headset's
 * camera; onEnd runs when it ends (the headset's menu, or exit()). Given remotes, a board
 * under the view shows remotes(session) each frame (the controller manager's check).
 * space: 'local-floor' puts the floor at the camera's feet;
 * 'local' starts the head at the camera's eyes, standing or seated (the game, which then
 * seats the camera itself: Renderer.setVr).
 */
export async function enterVr(
  scene: Scene, remotes: ((session: XRSession) => XrRemote[]) | null, onEnd: () => void, onFrame?: (remotes: XrRemote[]) => void,
  space: 'local' | 'local-floor' = 'local-floor',
): Promise<{ session: XRSession; camera: WebXRCamera; sessionManager: WebXRSessionManager; input: WebXRInput; exit(): Promise<void> }> {
  const xr = await WebXRDefaultExperience.CreateAsync(scene, {
    disableDefaultUI: true, disableTeleportation: true, disablePointerSelection: true,
    disableNearInteraction: true, disableHandTracking: true,
  });
  const from = scene.activeCamera;
  try {
    await xr.baseExperience.enterXRAsync('immersive-vr', space);
  } catch (error) {
    xr.dispose();
    throw error;
  }
  const camera = xr.baseExperience.camera;
  if (from) camera.setTransformationFromNonVRCamera(from, true);
  const session = xr.baseExperience.sessionManager.session;
  // Frames the headset can keep: 72 Hz where offered (the Quest 3 drew about 55 a second on
  // High, missing 90 Hz), and fewer pixels towards the lenses' edges, where they blur anyway.
  if (session.supportedFrameRates?.includes(VR_FRAME_RATE)) session.updateTargetFrameRate?.(VR_FRAME_RATE).catch(() => {});
  xr.baseExperience.sessionManager.fixedFoveation = VR_FOVEATION;
  const board = remotes && createXrBoard(scene, camera, () => remotes(session), onFrame);
  session.addEventListener('end', () => { board?.dispose(); xr.dispose(); onEnd(); }, { once: true });
  return { session, camera, sessionManager: xr.baseExperience.sessionManager, input: xr.input, exit: () => xr.baseExperience.exitXRAsync() };
}
