// Ambient occlusion on Ultra: the light dims a little in corners, where walls meet the ground and under
// what stands close to something else. Found from the depth the scene was drawn with (after McGuire et
// al. 2012, "Scalable Ambient Obscurance"), so what is on screen is what counts, leaves too, and nothing
// is drawn twice. Babylon's own (SSAO2) draws everything once more for its depth, with a shader of its
// own that cannot place our trees: it left them out, and darkened their leaves by the trunk or the wall
// behind them, as if the leaves were glass.
// Four passes: what hides the sky round each pixel, blurred across and down, at half the width and height,
// and that over the picture. On the camera that draws, never in VR or the goggles' view (the caller asks).
import '@babylonjs/core/Engines/Extensions/engine.renderTarget';
import '@babylonjs/core/PostProcesses/postProcessManager';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { RenderTargetWrapper } from '@babylonjs/core/Engines/renderTargetWrapper';
import type { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { ThinTexture } from '@babylonjs/core/Materials/Textures/thinTexture';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import type { Scene } from '@babylonjs/core/scene';
import { reportAsyncError } from '../platform/errors';

/** How far round a point it looks for what hides the sky, m, and how far from the eye it shows. */
const RADIUS = 1.5, FARTHEST = 300;
/** The part of the picture drawn for each of the first passes. */
const SHARE = 0.5;

// view.xy: half the view's width and height a metre ahead; view.z, view.w: turn a depth into metres.
const depths = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform highp sampler2D depths;
uniform vec4 view;
float metres(vec2 uv) { return view.z / (view.w - textureLod(depths, uv, 0.0).r); }
`;
// pixel.xy: one of the scene's, in shares of the picture; pixel.z: the radius on screen a metre ahead; pixel.w: where it ends, m.
// The surface's slope is taken by the nearer neighbour each way: across an edge the other one is something else.
// place() takes a pixel's middle: at half the size each point lies between two, and rounding would choose now one, now the other.
// (No comment in the shaders themselves: Babylon breaks one that holds a semicolon.)
ShaderStore.ShadersStore.occlusionPixelShader = /* glsl */ `${depths}
uniform vec4 pixel;
vec3 place(vec2 at) { vec2 uv = (floor(at / pixel.xy + 0.25) + 0.5) * pixel.xy; float z = metres(uv); return vec3((uv * 2.0 - 1.0) * view.xy * z, z); }
void main(void) {
  vec3 at = place(vUV);
  if (at.z > pixel.w) { gl_FragColor = vec4(1.0); return; }
  vec2 x = vec2(pixel.x, 0.0), y = vec2(0.0, pixel.y);
  vec3 left = at - place(vUV - x), right = place(vUV + x) - at, down = at - place(vUV - y), up = place(vUV + y) - at;
  vec3 n = normalize(cross(abs(down.z) < abs(up.z) ? down : up, abs(left.z) < abs(right.z) ? left : right));
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float reach = min(pixel.z / at.z, 0.15), hidden = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float outward = (float(i) + 0.5) / float(SAMPLES), angle = turn + float(i) * 2.39996;
    vec3 v = place(vUV + vec2(cos(angle), sin(angle) * view.x / view.y) * outward * reach) - at;
    float vv = dot(v, v), near = max(1.0 - vv / ${(RADIUS * RADIUS).toFixed(2)}, 0.0);
    hidden += near * max(dot(v, n) - 0.02 - 0.002 * at.z, 0.0) / sqrt(vv + 0.0001);
  }
  float light = 1.0 - min(STRENGTH * hidden / float(SAMPLES), 1.0) * (1.0 - smoothstep(0.75 * pixel.w, pixel.w, at.z));
  gl_FragColor = vec4(light, light, light, 1.0);
}`;
ShaderStore.ShadersStore.occlusionBlurPixelShader = /* glsl */ `${depths}
uniform sampler2D textureSampler;
uniform vec2 along;
void main(void) {
  float at = metres(vUV), sum = texture2D(textureSampler, vUV).r, weights = 1.0;
  if (at > ${FARTHEST.toFixed(1)}) { gl_FragColor = vec4(1.0); return; }
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 uv = vUV + float(i) * along;
    float weight = max(0.0, 1.0 - abs(metres(uv) - at) / (0.2 + 0.01 * at));
    sum += weight * texture2D(textureSampler, uv).r;
    weights += weight;
  }
  sum /= weights;
  gl_FragColor = vec4(sum, sum, sum, 1.0);
}`;
ShaderStore.ShadersStore.occlusionOverPixelShader = /* glsl */ `
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D picture;
void main(void) { gl_FragColor = vec4(texture2D(picture, vUV).rgb * texture2D(textureSampler, vUV).r, 1.0); }`;

function start(scene: Scene, camera: Camera) {
  const engine = scene.getEngine() as Engine;
  let depth: ThinTexture | undefined;
  const pass = (name: string, uniforms: string[], samplers: string[], size: number, defines?: string) => {
    const made = new PostProcess(name, name, uniforms, samplers, size, camera, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, engine, false, defines);
    made.autoClear = false; // each covers all of it
    return made;
  };
  // Each one's size is that of what it reads, as a share of the scene's: the first reads the scene.
  const occlusion = pass('occlusion', ['view', 'pixel'], ['depths'], 1, '#define SAMPLES 12\n#define STRENGTH 3.0');
  const across = pass('occlusionBlur', ['view', 'along'], ['depths'], SHARE), down = pass('occlusionBlur', ['view', 'along'], ['depths'], SHARE);
  const over = pass('occlusionOver', [], ['picture'], SHARE);
  occlusion.autoClear = true; // the scene is drawn on it
  occlusion.samples = Math.min(4, engine.getCaps().maxMSAASamples); // the canvas's own antialiasing is not for what is drawn elsewhere
  occlusion.onSizeChangedObservable.add(() => {
    const target: RenderTargetWrapper = occlusion.inputTexture;
    target.resolveMSAADepth = true;
    // With a stencil, as what it was drawn with: only the same kind can be copied.
    depth = new ThinTexture(target.createDepthStencilTexture(0, false, true, 1, Constants.TEXTUREFORMAT_DEPTH24_STENCIL8));
  });
  const see = (effect: Effect) => {
    const [px, , , , , py] = camera.getProjectionMatrix().m, { minZ: near, maxZ: far } = camera;
    effect.setTexture('depths', depth!);
    effect.setFloat4('view', 1 / px, 1 / py, near * far / (far - near), far / (far - near));
    return { px, near };
  };
  occlusion.onApply = (effect) => {
    const { px, near } = see(effect);
    // Near planes close to the eye leave few steps of depth far away: it ends where one is 10 cm.
    effect.setFloat4('pixel', 1 / occlusion.width, 1 / occlusion.height, RADIUS * px / 2, Math.min(FARTHEST, Math.sqrt(0.1 * near * 2 ** 24)));
  };
  across.onApply = (effect) => { see(effect); effect.setFloat2('along', 1 / across.width, 0); };
  down.onApply = (effect) => { see(effect); effect.setFloat2('along', 0, 1 / down.height); };
  over.onApply = (effect) => effect.setTextureFromPostProcess('picture', occlusion);
  return () => { for (const p of [occlusion, across, down, over]) p.dispose(camera); };
}

export function createAmbientOcclusion(scene: Scene) {
  let on: Camera | undefined, stop: (() => void) | undefined, failed = false;
  const update = (camera: Camera | undefined) => {
    if (failed || !scene.getEngine().getCaps().depthTextureExtension) camera = undefined;
    if (camera === on) return;
    stop?.();
    stop = undefined;
    on = camera;
    if (!camera) return;
    try {
      stop = start(scene, camera);
    } catch (e) {
      failed = true; // a screen without it, as on the other presets
      on = undefined;
      reportAsyncError(e);
    }
  };
  return {
    /** Each frame: the camera to show it on (on Ultra, out of VR and the goggles), or none. */
    update,
    dispose: () => update(undefined),
  };
}
