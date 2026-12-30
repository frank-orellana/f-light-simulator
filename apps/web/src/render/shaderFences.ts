// Shaders made beside the game where the browser cannot say whether one is ready (no KHR_parallel_shader_compile:
// Firefox, and Chrome and the Android app on phones). Babylon then asks each at once how it went, and the page stands still until
// it is made: 9 s in all of the Blackview's start, 0.4 s at a time on a Galaxy S21. The browser's other process makes them
// meanwhile. The answer waits for all that process was given before the question, other shaders too, so none is asked while any
// is still being made, of either view (the menu's aircraft, the flight): Firefox makes them all on one thread.
// What waits is not drawn yet, as on computers, where the browser can say (docs/PERFORMANCE.md, Loading).
import type { Engine } from '@babylonjs/core/Engines/engine';

/** Of KHR_parallel_shader_compile; only its being there counts, for Babylon does not wait then. */
const COMPLETION_STATUS_KHR = 0x91b1;

/** ms before it is looked at again: every mesh asks for its shader, and the answer changes between tasks only. */
const AGAIN = 4;

/** Each shader being made: a fence the GPU passes once it is. */
const making = new Map<object, { gl: WebGL2RenderingContext; sync: WebGLSync }>();
/** Those that were begun, passed or not. */
const begun = new WeakSet();
/** Those of graphics that were lost and came back: made anew, each with a fence of its own, and these are not asked after. */
const gone = new WeakSet();
let looked = -Infinity;

function allMade() {
  if (!making.size) return true;
  const now = performance.now();
  if (now - looked < AGAIN) return false;
  looked = now;
  for (const [shader, { gl, sync }] of making) {
    if (!gl.isContextLost()) {
      if (!gl.isSync(sync)) gone.add(shader);
      else if (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) continue;
    }
    gl.deleteSync(sync);
    making.delete(shader);
  }
  return !making.size;
}

/** Whether how this shader went can be asked without a wait; shader: any object that stands for it, first given right after it was linked. */
export function isMade(gl: WebGL2RenderingContext, shader: object): boolean {
  if (!begun.has(shader)) {
    begun.add(shader);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) making.set(shader, { gl, sync });
    gl.flush();
    return !sync;
  }
  return allMade() && !gone.has(shader);
}

export function compileBeside(engine: Engine) {
  const caps = engine.getCaps(), gl = engine._gl;
  if (caps.parallelShaderCompile || typeof gl.fenceSync !== 'function') return;
  caps.parallelShaderCompile = { COMPLETION_STATUS_KHR };
  engine._isRenderingStateCompiled = (pipeline) => {
    if (engine.isDisposed || (pipeline as { _isDisposed?: boolean })._isDisposed || !(pipeline as { program?: unknown }).program || !isMade(gl, pipeline)) return false;
    engine['_finalizePipelineContext'](pipeline as never);
    return true;
  };
}
