// Shaders made beside the game where the browser cannot say whether one is ready (no KHR_parallel_shader_compile:
// Chrome and the Android app on phones). Babylon then asks each at once how it went, and the page stands still until it is
// made: 9 s in all of the Blackview's start, 0.4 s at a time on a Galaxy S21. Asked only once the GPU has got
// past it, the browser's other process makes them meanwhile. What waits is not drawn yet, as on computers,
// where the browser can say (docs/PERFORMANCE.md, Loading).
import type { Engine } from '@babylonjs/core/Engines/engine';

/** Of KHR_parallel_shader_compile; only its being there counts, for Babylon does not wait then. */
const COMPLETION_STATUS_KHR = 0x91b1;

/** ms before the same one is asked again: every mesh with that shader asks, and the answer changes between tasks only. */
const AGAIN = 4;

export function compileBeside(engine: Engine) {
  const caps = engine.getCaps(), gl = engine._gl;
  if (caps.parallelShaderCompile || typeof gl.fenceSync !== 'function') return;
  caps.parallelShaderCompile = { COMPLETION_STATUS_KHR };
  type Pipeline = Parameters<Engine['_isRenderingStateCompiled']>[0];
  const fences = new WeakMap<Pipeline, { sync: WebGLSync; asked: number }>();
  engine._isRenderingStateCompiled = (pipeline) => {
    if (engine.isDisposed || (pipeline as { _isDisposed?: boolean })._isDisposed || !(pipeline as { program?: unknown }).program) return false;
    const fence = fences.get(pipeline), now = performance.now();
    if (!fence) {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) {
        fences.set(pipeline, { sync, asked: now });
        gl.flush();
        return false;
      }
    }
    if (fence) {
      if (now - fence.asked < AGAIN) return false;
      fence.asked = now;
      // Not to be asked after once the graphics were lost and came back: that shader is made anew, with its own.
      if (!gl.isContextLost() && (!gl.isSync(fence.sync) || gl.getSyncParameter(fence.sync, gl.SYNC_STATUS) !== gl.SIGNALED)) return false;
      gl.deleteSync(fence.sync);
      fences.delete(pipeline);
    }
    engine['_finalizePipelineContext'](pipeline as never);
    return true;
  };
  // One first asked for in a frame, by what is about to be drawn, is made once that frame is done, and its fence with it. Among the
  // draws either makes the graphics chip end the picture's pass, and a headset's picture of both eyes in one pass does not keep its
  // depth over that: the ground and trees drawn after it were missing (docs/PERFORMANCE.md, "Nothing but draws in a headset's picture").
  const prepare = engine._preparePipelineContextAsync.bind(engine), later: (() => void)[] = [];
  let inFrame = false;
  engine._preparePipelineContextAsync = (pipeline, ...how) => {
    const make = () => {
      if (engine.isDisposed || (pipeline as { _isDisposed?: boolean })._isDisposed) return;
      prepare(pipeline, ...how);
      engine._isRenderingStateCompiled(pipeline); // sets the fence
    };
    if (inFrame) later.push(make);
    else make();
  };
  engine.onBeginFrameObservable.add(() => { inFrame = true; });
  engine.onEndFrameObservable.add(() => {
    inFrame = false;
    for (const make of later.splice(0)) make();
  });
}
