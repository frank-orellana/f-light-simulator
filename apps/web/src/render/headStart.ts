// A head start for the browser in a headset. Chromium puts all a page asks of WebGL in a list, and its GPU process works
// through that only once it is handed over: for a frame of ours, at the end. In VR the page then stands waiting until all of
// it is done (3 ms over Washington's Mall), before the headset gets the picture and the next frame may begin: script and GPU
// process one after the other came to more than the 13.9 ms of a frame at 72 Hz (docs/PERFORMANCE.md, "Why standing still was not 72").
//
// So the list is handed over on the way too, and the GPU process works while the script makes the rest. gl.flush() does
// that as well, but also ends the picture's pass on the graphics chip, which then reads and writes all its pixels once more.
// What does nothing else: the browser hands a list over by itself once it is a sixteenth full (64 KB of 1 MB; a frame of ours
// is 16 KB), or half full while the GPU process is still busy with the last part. It is filled up with numbers for a shader
// that draws nothing. A browser with another list only misses the gain.
//
// What is left of the picture is handed over as soon as all is drawn, here with gl.flush(), as its pass ends there anyway. Left to wait
// while the script goes on for 100 ms and more (tiles built), such a picture often lost its depth, and with it the ground and trees.
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { Scene } from '@babylonjs/core/scene';

/**
 * After these shares of the picture's draws, and what fills the list so far then that it is handed over, bytes: at the first the GPU
 * process is idle, at the second mostly not. That one late, so that little is left to wait for at the end. Shadow maps drawn anew
 * come before the picture and are not counted: one of hundreds of draws put both places wrong, in its frame and in the next.
 */
const PARTS = [{ at: 0.15, fill: 66_000 }, { at: 0.85, fill: 530_000 }];
/** With fewer draws there is nothing to win. */
const FEW = 40;

const VERTEX = (size: number) => `#version 300 es
uniform vec4 filling[${size}];
uniform int which;
void main() { gl_Position = filling[which]; }`;
const FRAGMENT = `#version 300 es
precision mediump float;
out vec4 colour;
void main() { colour = vec4(1.0); }`;

/** Gives every frame of this scene its head start, until the function returned is called. */
export function giveHeadStart(scene: Scene): () => void {
  const engine = scene.getEngine() as ThinEngine, gl = engine._gl, size = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) - 8, program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX(size)], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // with the program
  }
  gl.linkProgram(program);
  const filling = gl.getUniformLocation(program, 'filling[0]'), numbers = new Float32Array(4 * size);
  if (!filling) { // the browser did not take it
    gl.deleteProgram(program);
    return () => {};
  }
  /** Draws of the picture so far, and where the list is to be handed over: as many as in the last frame, or nearly. */
  let draws = 0, next = 0, points: number[] = [], drawing = false;
  const begun = scene.onBeforeDrawPhaseObservable.add(() => {
    points = draws < FEW ? [] : PARTS.map(({ at }) => Math.round(at * draws));
    draws = next = 0;
    drawing = true;
  });
  const done = scene.onAfterDrawPhaseObservable.add(() => {
    drawing = false;
    gl.flush(); // the whole picture, now that nothing more is drawn in it
  });
  const report = engine._reportDrawCall;
  engine._reportDrawCall = function (...count) {
    report.apply(this, count);
    if (!drawing || ++draws !== points[next]) return;
    const { fill } = PARTS[next++];
    gl.useProgram(program);
    for (let left = fill; left > 0; left -= numbers.byteLength) gl.uniform4fv(filling, numbers);
    gl.useProgram((engine as unknown as { _currentProgram: WebGLProgram | null })._currentProgram); // about to draw
  };
  return () => {
    engine._reportDrawCall = report;
    begun.remove();
    done.remove();
    gl.deleteProgram(program);
  };
}
