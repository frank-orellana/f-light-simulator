// A head start for the browser in a headset. Chromium puts all a page asks of WebGL in a list, and its GPU process works
// through that only once it is handed over: for a frame of ours, at the end. In VR the page then stands waiting until all of
// it is done (3 ms over Washington's Mall), before the headset gets the picture and the next frame may begin: script and GPU
// process one after the other came to more than the 13.9 ms of a frame at 72 Hz (docs/PERFORMANCE.md, "Why standing still was not 72").
//
// So the list is handed over on the way too, and the GPU process works while the script makes the rest. gl.flush() does
// that as well, but also ends the picture's pass on the graphics chip, which then reads and writes all its pixels once more.
// What does nothing else: the browser hands a list over by itself once it is a sixteenth full (64 KB of 1 MB; a frame of ours
// is 16 KB). It is filled up with numbers for a shader that draws nothing. A browser with another list only misses the gain.
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';

/** What fills the list so far that it is handed over, bytes. */
const ENOUGH = 66_000;
/** After these shares of the frame's draws: each part is done by the time the next is handed over. */
const AT = [0.42, 0.77];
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

/** Gives every frame of this engine its head start, until the function returned is called. */
export function giveHeadStart(engine: ThinEngine): () => void {
  const gl = engine._gl, size = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) - 8, program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX(size)], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // with the program
  }
  gl.linkProgram(program);
  const filling = gl.getUniformLocation(program, 'filling[0]'), numbers = new Float32Array(4 * size), times = Math.ceil(ENOUGH / numbers.byteLength);
  if (!filling) { // the browser did not take it
    gl.deleteProgram(program);
    return () => {};
  }
  let draws = 0, next = 0, points: number[] = [];
  const begun = engine.onBeginFrameObservable.add(() => {
    points = draws < FEW ? [] : AT.map((share) => Math.round(share * draws)); // as many as in the last frame, or nearly
    draws = next = 0;
  });
  const report = engine._reportDrawCall;
  engine._reportDrawCall = function (...count) {
    report.apply(this, count);
    if (++draws !== points[next]) return;
    next++;
    gl.useProgram(program);
    for (let i = 0; i < times; i++) gl.uniform4fv(filling, numbers);
    gl.useProgram((engine as unknown as { _currentProgram: WebGLProgram | null })._currentProgram); // about to draw
  };
  return () => {
    engine._reportDrawCall = report;
    begun.remove();
    gl.deleteProgram(program);
  };
}
