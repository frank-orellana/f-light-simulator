// A photo, or a tree's picture with its clear parts, packed by the GPU into a quarter of its memory, in the blocks of
// 4x4 pixels that the graphics card reads as they are: BC7 on computers, ASTC on phones and headsets. As it loads, so
// that the files stay JPEG and PNG: a KTX2 file in this quality is some ten times a JPEG's size (docs/PERFORMANCE.md,
// Ground photos). A shader works out each block as one pixel of whole numbers; a buffer on the card carries those over
// to the packed texture.
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { InternalTexture } from '@babylonjs/core/Materials/Textures/internalTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { isMade } from './shaderFences.ts';

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

/** Both kinds: a line through the block's colours, from one end to the other, and each pixel's place on it. */
const fragment = (bc7: boolean) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
${bc7 ? '#define BC7' : ''}
uniform sampler2D photo;
uniform int level;
uniform ivec2 at; // the piece's first block
out uvec4 block;
uvec4 bits = uvec4(0u); // an output cannot be indexed
vec4 c[16];
bool opaque = true;
const vec4 MATTERS = vec4(1.0, 1.0, 1.0, 2.0); // squares of each one's error: an outline is seen more than a shade
#ifdef BC7
const int TOP = 15;
const float SHARE[16] = float[16](0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);
vec4 kept(vec4 v) { // 7 bits, and a last one that all four share: always 1 for opaque ones
  vec4 odd = clamp(floor(v * 0.5), 0.0, 127.0) * 2.0 + 1.0, even = clamp(floor(v * 0.5 + 0.5), 0.0, 127.0) * 2.0;
  return opaque || dot(odd - v, odd - v) <= dot(even - v, even - v) ? odd : even;
}
#else
const int TOP = 7;
const float SHARE[8] = float[8](0., 9., 18., 27., 37., 46., 55., 64.);
vec4 kept(vec4 v) { // with alpha there is room for 192 values: of each four from either end, not the last
  vec4 whole = clamp(floor(v + 0.5), 0.0, 255.0), low = step(whole, vec4(127.0)), from = mix(255.0 - whole, whole, low);
  return opaque ? whole : whole - step(2.5, mod(from, 4.0)) * (low * 2.0 - 1.0);
}
#endif
int places[16];
float place(vec4 a, vec4 b) { // sets places; how far off the block is, squared
  vec4 d = b - a;
  float along = max(dot(d * d, MATTERS), 1e-6), off = 0.0;
  for (int i = 0; i < 16; i++) {
    int near = clamp(int(dot((c[i] - a) * d, MATTERS) / along * float(TOP) + 0.5), 0, TOP);
    places[i] = near;
    vec4 e = a + d * SHARE[near] / 64.0 - c[i];
    off += dot(e * e, MATTERS);
  }
  return off;
}
void put(int at, int size, uint value) {
  int word = at >> 5, shift = at & 31;
  bits[word] |= value << shift;
  if (shift + size > 32) bits[word + 1] |= value >> (32 - shift);
}
#ifndef BC7
/** Up to five ends of a list, from one on, each 6 bits and a third of a value: those thirds are packed together in 8 bits among them. */
void putEnds(int at, uint ends[8], int from) {
  uint third[5] = uint[5](0u, 0u, 0u, 0u, 0u);
  int many = min(5, 8 - from);
  for (int i = 0; i < many; i++) third[i] = min(ends[from + i], 255u - ends[from + i]) & 3u;
  uint low = third[2] < 2u ? third[2] << 4 | third[1] << 2 | third[0] : third[1] < 2u ? third[1] << 4 | third[0] << 2 | 3u : 12u | third[0];
  uint all = third[4] < 2u ? third[4] << 7 | third[3] << 5 | low : third[3] < 2u ? third[3] << 7 | 96u | low : (low >> 2) << 5 | 28u | (low & 3u);
  for (int i = 0; i < many; i++) {
    uint end = ends[from + i], high = end >> 7;
    put(at, 6, ((high == 1u ? 255u - end : end) >> 2) << 1 | high);
    int size = i == 2 || i == 4 ? 1 : 2;
    put(at + 6, size, all & ((1u << size) - 1u));
    all >>= size;
    at += 6 + size;
  }
}
#endif
void main() {
  ivec2 corner = (at + ivec2(gl_FragCoord.xy)) * 4, last = textureSize(photo, level) - 1;
  vec4 mean = vec4(0.0), seen = vec4(0.0);
  for (int i = 0; i < 16; i++) {
    c[i] = texelFetch(photo, min(corner + ivec2(i & 3, i >> 2), last), level) * 255.0;
    seen += vec4(c[i].rgb, 1.0) * c[i].a;
    opaque = opaque && c[i].a > 254.5;
  }
  for (int i = 0; i < 16; i++) { // what is clear takes the colour of what is seen, and leaves the line to that
    if (seen.a > 0.0) c[i].rgb = mix(seen.rgb / seen.a, c[i].rgb, min(c[i].a / 128.0, 1.0));
    mean += c[i] / 16.0;
  }
  mat4 vary = mat4(0.0); // how the colours, and the alpha, vary together
  for (int i = 0; i < 16; i++) { vec4 d = c[i] - mean; vary += outerProduct(d, d); }
  vec4 axis = vary[3].w > 1.0 ? vary[3] : vec4(1.0); // from the alpha's: from all alike, a crown darker than what is round it could hide it
  for (int i = 0; i < 6; i++) {
    axis = vary * axis;
    axis /= max(max(max(abs(axis.x), abs(axis.y)), max(abs(axis.z), abs(axis.w))), 1e-6);
  }
  float len = length(axis);
  axis = len > 1e-3 ? axis / len : vec4(0.5);
  float lo = 1e9, hi = -1e9;
  for (int i = 0; i < 16; i++) { float t = dot(c[i] - mean, axis); lo = min(lo, t); hi = max(hi, t); }
  vec4 a = kept(mean + axis * lo), b = kept(mean + axis * hi);
  float off = place(a, b);
  for (int turn = 0; turn < 2; turn++) { // the ends that suit those places best
    float aa = 0.0, ab = 0.0, bb = 0.0; vec4 ac = vec4(0.0), bc = vec4(0.0);
    for (int i = 0; i < 16; i++) {
      float t = SHARE[places[i]] / 64.0, s = 1.0 - t;
      aa += s * s; ab += s * t; bb += t * t; ac += s * c[i]; bc += t * c[i];
    }
    float det = aa * bb - ab * ab;
    if (det < 1e-4) break;
    vec4 a2 = kept((ac * bb - bc * ab) / det), b2 = kept((bc * aa - ac * ab) / det);
    float off2 = place(a2, b2);
    if (off2 >= off) break;
    a = a2; b = b2; off = off2;
  }
  place(a, b);
#ifdef BC7
  bool turned = places[0] > 7; // the first place is kept without its highest bit
#else
  bool turned = a.x + a.y + a.z > b.x + b.y + b.z; // the darker end first, or it is read another way
#endif
  if (turned) { vec4 t = a; a = b; b = t; }
  uvec4 ua = uvec4(a), ub = uvec4(b);
#ifdef BC7
  put(0, 7, 64u); // mode 6
  for (int i = 0; i < 4; i++) { put(7 + i * 14, 7, ua[i] >> 1); put(14 + i * 14, 7, ub[i] >> 1); }
  put(63, 1, ua.a & 1u);
  put(64, 1, ub.a & 1u);
#else
  put(0, 17, opaque ? 0x10053u : 0x18053u); // 4x4 places of 3 bits, one line, ends as plain red, green and blue, and alpha
  uint ends[8];
  for (int i = 0; i < 4; i++) { ends[i * 2] = ua[i]; ends[i * 2 + 1] = ub[i]; }
  if (opaque) for (int i = 0; i < 6; i++) put(17 + i * 8, 8, ends[i]);
  else { putEnds(17, ends, 0); putEnds(55, ends, 5); }
#endif
  for (int i = 0; i < 16; i++) {
    uint p = uint(turned ? TOP - places[i] : places[i]);
#ifdef BC7
    put(i == 0 ? 65 : 64 + i * 4, i == 0 ? 3 : 4, p);
#else
    for (int bit = 0; bit < 3; bit++) put(127 - i * 3 - bit, 1, (p >> bit) & 1u); // from the end, backwards
#endif
  }
  block = bits;
}`;

/** side: a piece's, in blocks; most: the largest it may still become; over: how many in a row cost too much. asked: the card's own time for one, on its way. */
interface Packer {
  program: WebGLProgram; format: number; at: WebGLUniformLocation | null; level: WebGLUniformLocation | null; ready?: boolean;
  side: number; most: number; over?: number; asked?: { query: WebGLQuery; side: number };
}
/** A context that was lost comes back as the same object, with nothing in it: its packer goes then. */
const packers = new WeakMap<WebGL2RenderingContext, Packer | null>();

/** null: this device cannot. Its shader compiles meanwhile: on Windows it took 0.6 s, which would stop the picture. */
function packerOf(gl: WebGL2RenderingContext): Packer | null {
  let packer = packers.get(gl);
  if (packer !== undefined) return packer;
  const bptc = gl.getExtension('EXT_texture_compression_bptc'), astc = bptc ? null : gl.getExtension('WEBGL_compressed_texture_astc');
  const format = bptc?.COMPRESSED_RGBA_BPTC_UNORM_EXT ?? astc?.COMPRESSED_RGBA_ASTC_4x4_KHR;
  packer = null;
  if (format) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment(!!bptc)]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    packer = { program, format, at: null, level: null, side: FIRST, most: MOST };
  }
  packers.set(gl, packer);
  return packer;
}

function compiled(gl: WebGL2RenderingContext, packer: Packer): boolean {
  if (packer.ready) return true;
  const { program } = packer, parallel = gl.getExtension('KHR_parallel_shader_compile');
  if (!(parallel ? gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) : isMade(gl, program))) return false;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) {
      console.warn('Photos stay unpacked:', (gl.getAttachedShaders(program) ?? []).map((s) => gl.getShaderInfoLog(s)).join(' '), gl.getProgramInfoLog(program));
      packers.set(gl, null);
    }
    return false;
  }
  packer.at = gl.getUniformLocation(program, 'at');
  packer.level = gl.getUniformLocation(program, 'level');
  return packer.ready = true;
}

/**
 * Sides of a piece, in blocks of 4 px: the first one, and the least and the most that the card's time may make of it.
 * Without a timer all are like the first.
 */
const FIRST = 64, LEAST = 32, MOST = 256;
/** What a piece may cost the card, in ns. On a GeForce RTX 2060 the first takes 0.25 ms, the largest 1.4. */
const BUDGET = 2e6;

/** Has the card time a piece, where it can and no other time is being taken; returns what ends it. */
function timed(gl: WebGL2RenderingContext, packer: Packer, blocks: number): (() => void) | undefined {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!timer) return undefined;
  const { asked } = packer;
  if (asked) {
    if (!gl.getQueryParameter(asked.query, gl.QUERY_RESULT_AVAILABLE)) return undefined;
    const ns = gl.getQueryParameter(asked.query, gl.QUERY_RESULT) as number;
    gl.deleteQuery(asked.query);
    packer.asked = undefined;
    if (ns > 0 && asked.side === packer.side && !gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      packer.over = ns > BUDGET ? (packer.over ?? 0) + 1 : 0;
      // Four in a row: one in ten or so waits for something else. And never as large again.
      if (packer.over > 3) {
        packer.most = packer.side = Math.max(LEAST, packer.side / 2);
        packer.over = 0;
      } else if (ns * 2 <= BUDGET) packer.side = Math.min(packer.most, packer.side * 2);
    }
  }
  if (blocks < packer.side ** 2 || gl.getQuery(timer.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return undefined;
  const query = gl.createQuery();
  gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
  packer.asked = { query, side: packer.side };
  return () => gl.endQuery(timer.TIME_ELAPSED_EXT);
}

/**
 * How many sizes the packed photo has: down to 8 px of its shorter side for sides that are powers of two, so not the
 * last ones of a single block. Mesa 25.2.8's driver for Intel's 8th generation of graphics (HD 5500) crashes, and the context
 * is lost, when a buffer is uploaded into a size that does not begin at a multiple of 4 blocks in the texture's
 * memory; each begins where larger ones end, so all before it must be multiples of 16 px. No view shows a whole
 * photo that small; of a set's tree pictures the last has some 3 px for a view of a tree.
 * 0: the sizes would end while still large, and the photo stays as it is.
 */
export function packedLevels(width: number, height: number): number {
  let levels = 1;
  while ((width | height) % (8 << levels) === 0) levels++;
  return Math.min(width, height) >> (levels - 1) > 64 ? 0 : levels;
}

/**
 * Packs an RGBA8 texture and its smaller copies, each as it is, a piece at each next(); true from one that did.
 * Returns the packed one, or undefined where this device cannot. Leaves GL's state changed.
 */
export function* packing(gl: WebGL2RenderingContext, photo: WebGLTexture, width: number, height: number): Generator<boolean, WebGLTexture | undefined> {
  const levels = packedLevels(width, height);
  if (width % 4 || height % 4 || !levels || !packerOf(gl)) return undefined;
  let packer: Packer | null;
  while ((packer = packerOf(gl)) && !compiled(gl, packer)) yield false;
  if (!packer) return undefined;
  const packed = gl.createTexture(), blocks = gl.createTexture(), frame = gl.createFramebuffer(), buffer = gl.createBuffer(), corners = gl.createVertexArray();
  let whole = false;
  try {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, packed);
    gl.texStorage2D(gl.TEXTURE_2D, levels, packer.format, width, height);
    gl.bindTexture(gl.TEXTURE_2D, blocks);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, MOST, MOST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blocks, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, MOST * MOST * 16, gl.STREAM_COPY);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    let upload: (() => void) | undefined; // of the last piece: a frame later, or the card would be waited for
    let since = 0; // blocks since the last yield: the smallest copies go together
    for (let level = 0; level < levels; level++) {
      const w = Math.max(1, width >> level), h = Math.max(1, height >> level), across = Math.ceil(w / 4), down = Math.ceil(h / 4);
      for (let y = 0, side = packer.side; y < down; y += side, side = packer.side) for (let x = 0; x < across; x += side) {
        const bw = Math.min(side, across - x), bh = Math.min(side, down - y), end = timed(gl, packer, bw * bh);
        upload?.();
        for (const state of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(state);
        gl.colorMask(true, true, true, true);
        gl.bindVertexArray(corners);
        gl.useProgram(packer.program);
        gl.uniform2i(packer.at, x, y);
        gl.uniform1i(packer.level, level);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, photo);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.viewport(0, 0, bw, bh);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.readPixels(0, 0, bw, bh, gl.RGBA_INTEGER, gl.UNSIGNED_INT, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        upload = () => {
          gl.activeTexture(gl.TEXTURE0);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer);
          gl.bindTexture(gl.TEXTURE_2D, packed);
          gl.compressedTexSubImage2D(gl.TEXTURE_2D, level, x * 4, y * 4, Math.min(bw * 4, w - x * 4), Math.min(bh * 4, h - y * 4), packer.format, bw * bh * 16, 0);
          gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
        };
        gl.bindVertexArray(null);
        end?.();
        if ((since += bw * bh) < side * side / 2) continue;
        since = 0;
        yield true;
      }
    }
    upload?.();
    whole = true;
    return packed;
  } finally {
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(blocks);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(corners);
    if (!whole) gl.deleteTexture(packed);
  }
}

const lines = new WeakMap<Scene, Texture[]>();
/** Whether photos are still being packed. */
export const photosPacking = (scene: Scene) => !!lines.get(scene)?.length;
const packed = new WeakSet<InternalTexture>();
/** For the benchmark's count of texture memory: a byte a pixel, not four. */
export const isPacked = (texture: InternalTexture) => packed.has(texture);

const underlying = (texture: InternalTexture) => (texture._hardwareTexture?.underlyingResource ?? null) as WebGLTexture | null;

/** Has a photo that is loaded packed over the next frames, one photo after another; it is drawn as it is until then. */
export function packPhoto(scene: Scene, texture: Texture) {
  let line = lines.get(scene);
  if (!line) lines.set(scene, line = lineOf(scene));
  line.push(texture);
}

/** The scene's line of photos to pack, and what works through it. */
function lineOf(scene: Scene): Texture[] {
  const line: Texture[] = [], all = new Set<Texture>(), engine = scene.getEngine() as ThinEngine & Engine, gl = engine._gl;
  let job: { steps: ReturnType<typeof packing>; internal: InternalTexture; from: WebGLTexture } | undefined, lost = false;
  const drop = () => {
    job?.steps.return(undefined);
    job = undefined;
  };
  const each = engine.onEndFrameObservable.add(() => {
    if (!line.length || lost) return;
    const internal = line[0]._texture;
    // Gone, or made anew (a new map): what was packed so far is of no use.
    if (job && (job.internal !== internal || underlying(internal) !== job.from)) drop();
    if (!internal || packed.has(internal)) {
      const done = line.shift()!;
      if (internal) all.add(done); // one picture may have several textures, and the first may go before the others
      return;
    }
    if (!job) {
      const from = underlying(internal);
      if (!internal.isReady || !from) { line.push(line.shift()!); return; } // read again after a lost context
      job = { steps: packing(gl, from, internal.width, internal.height), internal, from };
    }
    const { done, value } = job.steps.next();
    if (value) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, engine._currentFramebuffer);
      engine.wipeCaches(true); // what Babylon thinks is bound no longer is
    }
    if (!done) return;
    if (value) {
      internal._hardwareTexture!.set(value as WebGLTexture);
      gl.deleteTexture(job.from);
      internal._cachedWrapU = internal._cachedWrapV = internal._cachedAnisotropicFilteringLevel = null; // set again as it is drawn
      engine.updateTextureSamplingMode(internal.samplingMode, internal);
      packed.add(internal);
      for (const photo of all) if (!photo._texture) all.delete(photo); // an earlier map's
      all.add(line[0]);
    }
    job = undefined;
    line.shift();
  });
  const away = engine.onContextLostObservable.add(() => {
    lost = true;
    drop();
  });
  // Babylon has read the photos again, or is reading them, as they are in their files; onLoad is not called for that.
  const back = engine.onContextRestoredObservable.add(() => {
    lost = false;
    packers.delete(gl);
    for (const photo of all) {
      if (!photo._texture) continue;
      packed.delete(photo._texture);
      line.push(photo);
    }
    all.clear();
  });
  scene.onDisposeObservable.addOnce(() => {
    drop();
    line.length = 0;
    engine.onEndFrameObservable.remove(each);
    engine.onContextLostObservable.remove(away);
    engine.onContextRestoredObservable.remove(back);
  });
  return line;
}
