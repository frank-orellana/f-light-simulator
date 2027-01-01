// VR (TODO.md, Platforms: "Quest 3 immersive VR"; docs/CONTROLLER_DB.md, "Quest 3
// remotes"): immersive VR from the current camera. The game's VR (developers' builds) flies
// with the remotes; the controller manager's VR check (apps/tools/game-controllers) shows a board of the
// remotes' raw channels, to check them against the xr-standard mapping, and records them.
// Needs a secure page: https, or localhost through `adb reverse`.
import { WebXRDefaultExperience } from '@babylonjs/core/XR/webXRDefaultExperience';
import { WebXRManagedOutputCanvasOptions } from '@babylonjs/core/XR/webXRManagedOutputCanvas';
import type { WebXRCamera } from '@babylonjs/core/XR/webXRCamera';
import type { WebXRSessionManager } from '@babylonjs/core/XR/webXRSessionManager';
import type { WebXRInput } from '@babylonjs/core/XR/webXRInput';
import type { Scene } from '@babylonjs/core/scene';
import type { XrRemote } from '../input/xrRead';
import { giveHeadStart } from './headStart';
import { drawEyesTogether, leaveLoadingView } from './multiview';
import { createXrBoard } from './xrBoard';

/** Refresh rate asked of the headset, Hz. */
const VR_FRAME_RATE = 72;
/** Fixed foveation, 0 (none) to 1: fewer pixels drawn towards the lenses' edges. The Quest's browser ignores it in one pass (multiview.ts). */
export const VR_FOVEATION = 0.5;
/**
 * Pixels drawn per side against the headset's default, which is under the Quest 3's own panels
 * and blurs small text. What it costs: docs/PERFORMANCE.md, "VR: both eyes in one pass".
 */
const VR_PIXELS = 1.2;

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
 * seats the camera itself: Renderer.setVr). While waits() the headset keeps its loading view.
 */
export async function enterVr(
  scene: Scene, remotes: ((session: XRSession) => XrRemote[]) | null, onEnd: () => void, onFrame?: (remotes: XrRemote[]) => void,
  space: 'local' | 'local-floor' = 'local-floor', waits?: () => boolean,
): Promise<{ session: XRSession; camera: WebXRCamera; sessionManager: WebXRSessionManager; input: WebXRInput; exit(): Promise<void> }> {
  const output = WebXRManagedOutputCanvasOptions.GetDefaults(scene.getEngine());
  output.canvasOptions = { ...output.canvasOptions, framebufferScaleFactor: VR_PIXELS };
  const xr = await WebXRDefaultExperience.CreateAsync(scene, {
    outputCanvasOptions: output,
    disableDefaultUI: true, disableTeleportation: true, disablePointerSelection: true,
    disableNearInteraction: true, disableHandTracking: true,
  });
  drawEyesTogether(scene.getEngine(), xr.baseExperience.featuresManager, VR_PIXELS);
  if (waits) leaveLoadingView(scene, xr.baseExperience.sessionManager, waits);
  const from = scene.activeCamera;
  try {
    await xr.baseExperience.enterXRAsync('immersive-vr', space, xr.renderTarget); // left out, Babylon makes one without VR_PIXELS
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
  const endHeadStart = giveHeadStart(scene);
  const board = remotes && createXrBoard(scene, camera, () => remotes(session), onFrame);
  session.addEventListener('end', () => {
    board?.dispose();
    endHeadStart();
    // Babylon hands each eye's camera the scene's render targets (the kept shadows, the radio's screen) and disposes of them with it: they are still the scene's.
    for (const eye of camera.rigCameras) eye.customRenderTargets.length = 0;
    xr.dispose();
    onEnd();
  }, { once: true });
  return { session, camera, sessionManager: xr.baseExperience.sessionManager, input: xr.input, exit: () => xr.baseExperience.exitXRAsync() };
}
