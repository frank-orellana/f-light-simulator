// The pictures that the loading screen waits for. The page is done with one once it has asked for it, the graphics card only
// later: the first of a place, with all its ground, houses and shadows new to it, takes a phone 0.1 to 0.4 s. A hidden canvas
// does not hold the page up meanwhile, so the loading screen went, and the first frame the player saw stood still.

/** So many with nothing missing: the first also asks for the shaders that only a picture asks for, the shadows' and the batches'. */
const WHOLE = 2;

/** One is on its way at a time. Without fences (WebGL 1) none is waited for. */
export function createLastPicture(gl: WebGL2RenderingContext) {
  const fences = typeof gl.fenceSync === 'function';
  let sync: WebGLSync | undefined, whole = false, drawn = 0;
  const isDrawing = () => {
    if (!sync) return false;
    if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED) return true; // nothing at all once the graphics were lost
    gl.deleteSync(sync);
    sync = undefined;
    drawn = whole ? drawn + 1 : 0;
    return false;
  };
  return {
    /** Whether the graphics card is still at the last one. */
    get drawing() { return isDrawing(); },
    /** One was asked for just now; all: with nothing missing. */
    asked(all: boolean) {
      if (!fences) return;
      whole = all;
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? undefined; // none once the graphics are lost
      gl.flush();
    },
    /** What was drawn before counts for nothing. */
    again() {
      whole = false;
      drawn = 0;
    },
    /** All is drawn, and nothing more on its way. */
    get isThere() { return !fences || gl.isContextLost() || (!isDrawing() && drawn >= WHOLE); },
  };
}
