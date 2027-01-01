// What `pnpm devices starts` (starts.ts) runs in the page, before the game's own scripts. Each function is sent there
// as its text: nothing of this module is in reach inside it.
import type { Seen } from '../../../scripts/startsStats.ts';

type Counted = Record<string, (...args: unknown[]) => unknown>;
interface Page { __start: Seen; __session?: { end(): Promise<void> }; __afterPicture?: () => void }

/** Each frame's time, on the screen and in the headset (there with its draw calls); when Fly, the menu's end and the loading screen's came. */
export function recordStart() {
  const page = globalThis as unknown as Page;
  const seen: Seen = page.__start = { frames: [], xr: [], marks: {}, whole: 0, lost: [], errors: [] };
  let draws = 0;
  const count = (on: Counted, name: string) => {
    const own = on[name];
    on[name] = function (this: unknown, ...args: unknown[]) { draws++; return own.apply(this, args); };
  };
  const gl = WebGL2RenderingContext.prototype as unknown as Counted;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) count(gl, name);
  const extension = gl.getExtension, counted = new WeakSet();
  gl.getExtension = function (this: unknown, ...args: unknown[]) {
    const got = extension.apply(this, args) as Counted | null;
    if (got && !counted.has(got)) {
      counted.add(got);
      for (const name of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) if (got[name]) count(got, name);
    }
    return got;
  };
  const look = () => {
    const { marks } = seen, now = performance.now();
    if (!marks.fly || marks.flight || document.querySelector('.start')) return;
    if (!marks.flying) marks.flying = now;
    else if (!document.querySelector('.race-loading')) marks.flight = now;
  };
  const tick = (now: number) => {
    requestAnimationFrame(tick);
    seen.frames.push(now);
    look();
  };
  requestAnimationFrame(tick);
  const session = (globalThis as unknown as { XRSession?: { prototype: { requestAnimationFrame(cb: (t: number, frame: unknown) => void): number } } }).XRSession;
  if (session) {
    const ask = session.prototype.requestAnimationFrame;
    session.prototype.requestAnimationFrame = function (cb) {
      page.__session = this as unknown as Page['__session'];
      return ask.call(this, (t, frame) => {
        draws = 0;
        cb(t, frame);
        page.__afterPicture?.();
        seen.xr.push([t, draws]);
        draws = 0;
        look();
      });
    };
  }
  // The only click of the start: Fly.
  addEventListener('click', () => { seen.marks.fly ??= performance.now(); }, true);
  addEventListener('error', (e) => seen.errors.push(e.message));
  addEventListener('unhandledrejection', (e) => seen.errors.push(String(e.reason)));
  addEventListener('webglcontextlost', () => seen.errors.push('WebGL context lost'), true);
}

/**
 * --lost: the headset's pictures that lose their depth on the way (docs/PERFORMANCE.md, "In VR"): a hidden point writes
 * its depth with the first draw, and is asked for before the depth is cleared for the boards. Run before recordStart,
 * so the point is not counted among the game's draws.
 */
export function watchDepth() {
  const page = globalThis as unknown as Page;
  const P = WebGL2RenderingContext.prototype as unknown as Counted;
  // The calls as they are, for its own use: not counted among the game's.
  const raw: Record<string, (...args: never[]) => never> = {};
  for (const name of Object.getOwnPropertyNames(P)) {
    const value = Object.getOwnPropertyDescriptor(P, name)!.value as unknown;
    if (typeof value === 'function') raw[name] = value as never;
  }
  const call = (gl: unknown, name: string, ...args: unknown[]) => (raw[name] as unknown as (...a: unknown[]) => unknown).apply(gl, args);
  const now = { program: null as unknown, array: null as unknown, func: 513, mask: true, color: [true, true, true, true], on: new Set<number>(), target: null as unknown };
  let gl: unknown, point: { program: unknown; array: unknown } | undefined, eyes: unknown, drawn = 0, begun = false, frame = 0;
  const asked: { query: unknown; frame: number; at: number }[] = [], free: unknown[] = [];
  const wrap = (on: Counted, name: string, before: (...args: unknown[]) => void) => {
    const own = on[name];
    on[name] = function (this: unknown, ...args: unknown[]) { before.apply(this, args); return own.apply(this, args); };
  };
  const make = () => {
    const shader = (type: number, source: string) => { const s = call(gl, 'createShader', type); call(gl, 'shaderSource', s, source); call(gl, 'compileShader', s); return s; };
    const program = call(gl, 'createProgram');
    call(gl, 'attachShader', program, shader(35633, '#version 300 es\n#extension GL_OVR_multiview2 : require\nlayout(num_views=2) in;\nvoid main() { gl_Position = vec4(-0.985, -0.985, 0.4, 1.0); gl_PointSize = 6.0; }'));
    call(gl, 'attachShader', program, shader(35632, '#version 300 es\nprecision mediump float; out vec4 c; void main() { c = vec4(0.0); }'));
    call(gl, 'linkProgram', program);
    return { program, array: call(gl, 'createVertexArray') };
  };
  /** The point drawn with this depth test, and all put back as the game had it. */
  const draw = (func: number, write: boolean) => {
    const off = [3042, 2884, 2960, 3089].filter((cap) => now.on.has(cap));
    for (const cap of off) call(gl, 'disable', cap);
    call(gl, 'enable', 2929);
    call(gl, 'useProgram', point!.program);
    call(gl, 'bindVertexArray', point!.array);
    call(gl, 'depthFunc', func);
    call(gl, 'depthMask', write);
    call(gl, 'colorMask', false, false, false, false);
    call(gl, 'drawArrays', 0, 0, 1);
    call(gl, 'useProgram', now.program);
    call(gl, 'bindVertexArray', now.array);
    call(gl, 'depthFunc', now.func);
    call(gl, 'depthMask', now.mask);
    call(gl, 'colorMask', ...now.color);
    for (const cap of off) call(gl, 'enable', cap);
    if (!now.on.has(2929)) call(gl, 'disable', 2929);
  };
  wrap(P, 'useProgram', (program) => { now.program = program; });
  wrap(P, 'bindVertexArray', (array) => { now.array = array; });
  wrap(P, 'depthFunc', (func) => { now.func = func as number; });
  wrap(P, 'depthMask', (mask) => { now.mask = mask as boolean; });
  wrap(P, 'colorMask', (...color) => { now.color = color as boolean[]; });
  wrap(P, 'enable', (cap) => { now.on.add(cap as number); });
  wrap(P, 'disable', (cap) => { now.on.delete(cap as number); });
  wrap(P, 'bindFramebuffer', (_, target) => { now.target = target; });
  /** Before each draw of the game's: the point written once the first draw into the eyes is over. */
  const drawing = () => {
    if (!eyes || now.target !== eyes || !page.__session) return;
    drawn++;
    if (drawn === 2 && point) { draw(519, true); begun = true; }
  };
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) wrap(P, name, drawing);
  const extension = P.getExtension, seen = new WeakSet();
  P.getExtension = function (this: unknown, ...args: unknown[]) {
    const got = extension.apply(this, args) as Counted | null;
    if (got && !seen.has(got)) {
      seen.add(got);
      for (const name of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) if (got[name]) wrap(got, name, drawing);
      for (const name of ['framebufferTextureMultiviewOVR', 'framebufferTextureMultisampleMultiviewOVR']) if (got[name]) wrap(got, name, () => { eyes = now.target; });
    }
    return got;
  };
  wrap(P, 'clear', function (this: unknown, mask) {
    // The eyes' picture is cleared whole at its start, and its depth alone before the boards.
    if (now.target && mask === 17664 && page.__session) { eyes = now.target; gl = this; }
    if (!begun || now.target !== eyes || mask !== 1280) return;
    begun = false;
    const query = free.pop() ?? call(gl, 'createQuery');
    call(gl, 'beginQuery', 35887, query);
    draw(514, false);
    call(gl, 'endQuery', 35887);
    asked.push({ query, frame, at: performance.now() });
  });
  page.__afterPicture = () => {
    // Made between two pictures: inside one, it costs that one its depth.
    if (gl && eyes && !point) point = make();
    while (asked.length && asked[0].frame < frame && call(gl, 'getQueryParameter', asked[0].query, 34919)) {
      const one = asked.shift()!;
      if (call(gl, 'getQueryParameter', one.query, 34918)) page.__start.whole++;
      else page.__start.lost.push(one.at);
      free.push(one.query);
    }
    frame++;
    drawn = 0;
    begun = false;
  };
}
