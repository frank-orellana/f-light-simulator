// A photo packed by the GPU into a quarter of its memory, in the blocks of 4x4 pixels that the graphics card reads
// as they are: BC7 on computers, ASTC on phones and headsets. As it loads, so that the files stay JPEG: a KTX2 file
// in this quality is some ten times a JPEG's size (docs/PERFORMANCE.md, Ground photos). A shader works out each block
// as one pixel of whole numbers; a buffer on the card carries those over to the packed texture.
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { InternalTexture } from '@babylonjs/core/Materials/Textures/internalTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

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
vec3 c[16];
#ifdef BC7
const int TOP = 15;
const float SHARE[16] = float[16](0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);
vec3 kept(vec3 v) { return clamp(floor(v * 0.5), 0.0, 127.0) * 2.0 + 1.0; } // 7 bits, and a last one that is always 1
#else
const int TOP = 7;
const float SHARE[8] = float[8](0., 9., 18., 27., 37., 46., 55., 64.);
vec3 kept(vec3 v) { return clamp(floor(v + 0.5), 0.0, 255.0); }
#endif
int places[16];
float place(vec3 a, vec3 b) { // sets places; how far off the block is, squared
  vec3 d = b - a;
  float along = max(dot(d, d), 1e-6), off = 0.0;
  for (int i = 0; i < 16; i++) {
    int near = clamp(int(dot(c[i] - a, d) / along * float(TOP) + 0.5), 0, TOP);
    places[i] = near;
    vec3 e = a + d * SHARE[near] / 64.0 - c[i];
    off += dot(e, e);
  }
  return off;
}
void put(int at, int size, uint value) {
  int word = at >> 5, shift = at & 31;
  bits[word] |= value << shift;
  if (shift + size > 32) bits[word + 1] |= value >> (32 - shift);
}
void main() {
  ivec2 corner = (at + ivec2(gl_FragCoord.xy)) * 4, last = textureSize(photo, level) - 1;
  vec3 mean = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    c[i] = texelFetch(photo, min(corner + ivec2(i & 3, i >> 2), last), level).rgb * 255.0;
    mean += c[i] / 16.0;
  }
  vec3 xx = vec3(0.0), xy = vec3(0.0); // how the colours vary together
  for (int i = 0; i < 16; i++) { vec3 d = c[i] - mean; xx += d * d; xy += d.xyz * d.yzx; }
  vec3 axis = vec3(1.0);
  for (int i = 0; i < 6; i++) {
    axis = vec3(dot(axis, vec3(xx.x, xy.x, xy.z)), dot(axis, vec3(xy.x, xx.y, xy.y)), dot(axis, vec3(xy.z, xy.y, xx.z)));
    axis /= max(max(abs(axis.x), max(abs(axis.y), abs(axis.z))), 1e-6);
  }
  float len = length(axis);
  axis = len > 1e-3 ? axis / len : vec3(0.57735);
  float lo = 1e9, hi = -1e9;
  for (int i = 0; i < 16; i++) { float t = dot(c[i] - mean, axis); lo = min(lo, t); hi = max(hi, t); }
  vec3 a = kept(mean + axis * lo), b = kept(mean + axis * hi);
  float off = place(a, b);
  for (int turn = 0; turn < 2; turn++) { // the ends that suit those places best
    float aa = 0.0, ab = 0.0, bb = 0.0; vec3 ac = vec3(0.0), bc = vec3(0.0);
    for (int i = 0; i < 16; i++) {
      float t = SHARE[places[i]] / 64.0, s = 1.0 - t;
      aa += s * s; ab += s * t; bb += t * t; ac += s * c[i]; bc += t * c[i];
    }
    float det = aa * bb - ab * ab;
    if (det < 1e-4) break;
    vec3 a2 = kept((ac * bb - bc * ab) / det), b2 = kept((bc * aa - ac * ab) / det);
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
  if (turned) { vec3 t = a; a = b; b = t; }
  uvec3 ua = uvec3(a), ub = uvec3(b);
#ifdef BC7
  put(0, 7, 64u); // mode 6
  for (int i = 0; i < 3; i++) { put(7 + i * 14, 7, ua[i] >> 1); put(14 + i * 14, 7, ub[i] >> 1); }
  put(49, 14, 16383u); // opaque
  put(63, 2, 3u);
#else
  put(0, 17, 0x10053u); // 4x4 places of 3 bits, one line, ends as plain red, green and blue
  for (int i = 0; i < 3; i++) { put(17 + i * 16, 8, ua[i]); put(25 + i * 16, 8, ub[i]); }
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

interface Packer { program: WebGLProgram; format: number; at: WebGLUniformLocation | null; level: WebGLUniformLocation | null; ready?: boolean }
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
    packer = { program, format, at: null, level: null };
  }
  packers.set(gl, packer);
  return packer;
}

function compiled(gl: WebGL2RenderingContext, packer: Packer): boolean {
  if (packer.ready) return true;
  const { program } = packer, parallel = gl.getExtension('KHR_parallel_shader_compile');
  if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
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

/** Side of a piece, in blocks: 1024 px, 3 ms on a GeForce RTX 2060. */
const PIECE = 256;

/**
 * Packs an opaque RGBA8 texture and its smaller copies, a piece at each next(); true from one that did.
 * Returns the packed one, or undefined where this device cannot. Leaves GL's state changed.
 */
export function* packing(gl: WebGL2RenderingContext, photo: WebGLTexture, width: number, height: number): Generator<boolean, WebGLTexture | undefined> {
  if (width % 4 || height % 4 || !packerOf(gl)) return undefined;
  let packer: Packer | null;
  while ((packer = packerOf(gl)) && !compiled(gl, packer)) yield false;
  if (!packer) return undefined;
  const levels = Math.floor(Math.log2(Math.max(width, height))) + 1;
  const packed = gl.createTexture(), blocks = gl.createTexture(), frame = gl.createFramebuffer(), buffer = gl.createBuffer(), corners = gl.createVertexArray();
  let whole = false;
  try {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, packed);
    gl.texStorage2D(gl.TEXTURE_2D, levels, packer.format, width, height);
    gl.bindTexture(gl.TEXTURE_2D, blocks);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, PIECE, PIECE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blocks, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, PIECE * PIECE * 16, gl.STREAM_COPY);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    for (let level = 0; level < levels; level++) {
      const w = Math.max(1, width >> level), h = Math.max(1, height >> level), across = Math.ceil(w / 4), down = Math.ceil(h / 4);
      for (let y = 0; y < down; y += PIECE) for (let x = 0; x < across; x += PIECE) {
        const bw = Math.min(PIECE, across - x), bh = Math.min(PIECE, down - y);
        for (const state of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(state);
        gl.colorMask(true, true, true, true);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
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
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer);
        gl.bindTexture(gl.TEXTURE_2D, packed);
        gl.compressedTexSubImage2D(gl.TEXTURE_2D, level, x * 4, y * 4, Math.min(bw * 4, w - x * 4), Math.min(bh * 4, h - y * 4), packer.format, bw * bh * 16, 0);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
        gl.bindVertexArray(null);
        if (across > PIECE / 2) yield true; // all the small copies together
      }
    }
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
    if (!internal || packed.has(internal)) { line.shift(); return; }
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
