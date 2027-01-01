// What draws a scene frame after frame. Babylon asks for the next frame only once this one is done: an error in one,
// of ours or of Babylon's, was the last frame the player ever saw.
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';

/** ms of frames that all fail until onFailing is told; a pause between two of them (a hidden page) counts for A_PAUSE at most. */
const FAILING_MS = 3000, A_PAUSE = 500;
/** Kinds of error told a page, in case each frame has another. */
const MOST_KINDS = 20;
/** Errors with the same last calls are one kind: as many as a report shows (describeError). */
const CALLS = 4;

type Frame = (time: number, xrFrame?: XRFrame) => void;
/** Babylon's own, not in its types. */
interface Insides {
  _queueNewFrame(frame: Frame, from: unknown): number;
  _queueNewFrameForRenderLoop(): void;
  _currentRenderTarget: unknown;
}
interface SceneInsides { _singleViewSceneUbo: UniformBuffer; _viewPassId: number; _intermediateRendering: boolean }

const told = new Set<string>();
/**
 * As an error nobody caught, which it was: to telemetry (platform/errors.ts), the console and the tests that listen for page
 * errors. Once for each kind, not once a frame.
 */
function tell(error: unknown) {
  const kind = (error instanceof Error && error.stack?.split('\n').filter((line) => /:\d+:\d+/.test(line)).slice(0, CALLS).join()) || String(error);
  if (told.has(kind) || told.size >= MOST_KINDS) return;
  told.add(kind);
  reportError(error);
}

/**
 * Draws the scene for as long as its engine runs: draw() each frame, on the screen and in VR. One that throws is told
 * and left as it is, and the next comes all the same. draw gives false for a frame it left out (a frame-rate limit).
 * onFailing: none has been drawn for some seconds, each of them failed; told once.
 */
export function drawFrames(scene: Scene, draw: () => unknown, onFailing?: () => void) {
  const engine = scene.getEngine() as Engine, insides = engine as unknown as Insides;
  let failing = 0, failedAt: number | undefined;
  const failed = (error: unknown) => {
    tell(error);
    const now = performance.now(), before = failing;
    if (failedAt !== undefined) failing += Math.min(now - failedAt, A_PAUSE);
    failedAt = now;
    if (onFailing && before < FAILING_MS && failing >= FAILING_MS) queueMicrotask(onFailing); // after the frame: it may end VR, whose frame this is
  };
  // What fails around draw(): who listens to the start and end of a frame, and the headset's poses and remotes.
  const queue = insides._queueNewFrame, safe = new WeakMap<Frame, Frame>();
  let queued = false;
  const guarded = (frame: Frame): Frame => (time, xrFrame) => {
    queued = false;
    try {
      frame(time, xrFrame);
    } catch (error) {
      failed(error);
      if (!queued && engine.activeRenderLoops.length) insides._queueNewFrameForRenderLoop();
    }
  };
  insides._queueNewFrame = (frame, from) => {
    queued = true;
    let it = safe.get(frame);
    if (!it) safe.set(frame, it = guarded(frame));
    return queue.call(engine, it, from);
  };
  engine.runRenderLoop(() => {
    try {
      if (draw() === false) return;
      if (failedAt === undefined) return;
      failing = 0;
      failedAt = undefined;
    } catch (error) {
      failed(error); // here, so that Babylon ends the frame as any other
    }
  });
}

/** scene.render(); cut off by an error, what Babylon changes while it draws and puts back at the end is put back, for the next frame. */
export function renderScene(scene: Scene) {
  const insides = scene as unknown as SceneInsides;
  const camera = scene.activeCamera, uniforms = insides._singleViewSceneUbo, pass = insides._viewPassId;
  try {
    scene.render();
  } catch (error) {
    const engine = scene.getEngine() as Engine, target = (engine as unknown as Insides)._currentRenderTarget;
    // In the middle of a shadow map or another picture of its own: its camera and matrices were the scene's, and one drawn only once is not done.
    scene.activeCamera = camera;
    scene.setSceneUniformBuffer(uniforms);
    insides._viewPassId = pass;
    insides._intermediateRendering = false;
    for (const texture of scene.textures) if (target && texture.isRenderTarget && (texture as RenderTargetTexture).renderTarget === target) (texture as RenderTargetTexture).resetRefreshCounter();
    engine.setColorWrite(true);
    engine.restoreDefaultFramebuffer();
    engine.wipeCaches(true);
    throw error;
  }
}
