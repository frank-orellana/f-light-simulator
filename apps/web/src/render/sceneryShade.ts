// The scenery's own shadows (trees, houses), drawn once and kept: the scenery stands still and
// so does the sun, so a picture of how deep the sunlight reaches (a shadow map) round the
// camera stays true until the camera has moved on, or the scenery or the sun changes. Drawn
// anew every frame, these shadows took a third of the frame on the High preset. The
// aircraft's shadow, the one that moves, has its own small map every frame (sun.ts).
// There are three maps (TIERS), each wider and coarser than the one before, which fades into
// it. The last has the buildings only (on Ultra the trees too): they are few triangles, and trees many, cut out.
// Nothing is made beforehand and nothing is known of what casts: whatever trees and scenery
// the field has are drawn, so new kinds need nothing here. What changes the casters must say
// so (the version given to update).
// A material shows these shadows once given to receiveShade, on meshes that receive shadows.
import { Constants } from '@babylonjs/core/Engines/constants';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Shaders/ShadersInclude/shadowsFragmentFunctions';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { isWeakMobileGpu } from '@f-light/core/gpu';
import { showsShade } from './aircraftShade';
import { drawRuns, isPooled } from './pool';
import { cellsOf, drawCells, drawOnly, type TreeCell } from './treeCells';

/**
 * Each map covers reach round its middle, m, and is size pixels wide. It is drawn anew once
 * the camera is step from its middle, and fades out over as much at its edge: so it is whole
 * to reach - 2 step from the camera, at the least.
 * parts: where no frame may be late, in VR, it is drawn in so many frames, a strip each, in a second map
 * that then takes its place: half of the frames with all of it, 300 draws and more, were late on a Quest 3.
 */
const TIERS: { reach: number; step: number; size: number; trees: boolean; parts?: number }[] = [
  { reach: 300, step: 60, size: 2048, trees: true }, // a pixel is 29 cm
  { reach: 1250, step: 125, size: 4096, trees: true, parts: 4 }, // 61 cm
  { reach: 3000, step: 500, size: 2048, trees: false }, // 2.9 m
];
/**
 * What casts looks itself up this far off its surface, in pixels: about what the soft edges
 * span. Nearer, walls the sun grazes would shade themselves in stripes. The last map's would be
 * higher than a house, so what casts does not use it. What lies on a caster, as a road on a deck,
 * is at the same depth as it and so is looked up the same.
 */
const OFF = 1.85;
/** Scenery this far above or below the ground at the middle still casts, m. */
const HEIGHT = 400;

const SAMPLERS = TIERS.map((_, i) => `shadeMap${i}`);
/** How wide each map is, px: written in the shader, as a tablet takes 1 ms longer over uniforms. */
const SIZES = TIERS.map((_, i) => `SCENERY_SIZE${i}`);

/** What casts shadows on the scenery, and how far from the eye each is drawn at all, m. */
export interface Casters { trees: readonly AbstractMesh[]; buildings: readonly AbstractMesh[]; treeReach?: number; reach?: number }
/**
 * Scenery that comes or goes has a map drawn again this long after the last time, ms: as it streams in,
 * something does at every other frame.
 */
const AGAIN = 1000;
/** All that casts, the buildings first, and the ball round each (x, y, z, radius): looked through for each map drawn. */
interface Known { version: number; meshes: readonly AbstractMesh[]; buildings: number; balls: Float64Array; treeReach: number; reach: number }
function know({ buildings, trees, treeReach = Infinity, reach = Infinity }: Casters, version: number): Known {
  const meshes = [...buildings, ...trees], balls = new Float64Array(4 * meshes.length);
  meshes.forEach((mesh, i) => {
    const { centerWorld: c, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
    balls.set([c.x, c.y, c.z, radiusWorld], 4 * i);
  });
  return { version, meshes, buildings: buildings.length, balls, treeReach, reach };
}

// Out of Babylon's shadow shader: its PCSS functions, at the end, which nothing here uses. They take an array of 64
// points, and Chrome from 160 on Android and Linux (and WebKit on Linux) take that for 64 textures and refuse the
// whole shader: no ground, no game (docs/DECISIONS.md, Rendering and performance).
const shadows = ShaderStore.IncludesShadersStore;
shadows.shadowsFragmentFunctions = shadows.shadowsFragmentFunctions.replace(/const vec3 PoissonSamplers32\[[^]*(?=#endif\s+#endif\s*$)/, '');

/**
 * A soft shadow map without the 16 bytes a pixel of colour Babylon's has beside its depth,
 * never drawn nor read with this filtering: one byte, as there must be some.
 */
export class DepthShadow extends ShadowGenerator {
  /** Whether anything in sight shows it: else it is not drawn, but for the first times, when its shaders are made. */
  wanted = true;
  constructor(size: number, light: DirectionalLight) {
    super(size, light, false, undefined, true);
    this.usePercentageCloserFiltering = true;
    this.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  }
  /** What it covers is worked out anew: Babylon does that only once the light has moved. */
  fitAgain() { this['_cachedPosition'].setAll(Number.MAX_VALUE); }
  protected override _createTargetRenderTexture() {
    this._textureType = Constants.TEXTURETYPE_UNSIGNED_BYTE;
    super._createTargetRenderTexture();
    const map = this._shadowMap!, isDue = map._shouldRender.bind(map);
    let first = 60;
    map._shouldRender = () => (this.wanted || first-- > 0) && isDue();
  }
  /** The shader each solid, stiff part was last found ready with. */
  private readonly known = new WeakMap<SubMesh, Effect>();
  /** Babylon writes out the part's shader settings to compare them, for each part, each frame: for those here they never change. */
  override isReady(subMesh: SubMesh, useInstances: boolean, isTransparent: boolean) {
    const mesh = subMesh.getMesh(), material = subMesh.getMaterial();
    const plain = !!material && !useInstances && !isTransparent && !this.normalBias && !material.shadowDepthWrapper
      && !mesh.skeleton && !mesh.morphTargetManager && !mesh.bakedVertexAnimationManager
      && !material.needAlphaTestingForMesh(mesh) && !material.needAlphaBlendingForMesh(mesh);
    if (plain && subMesh.effect && this.known.get(subMesh) === subMesh.effect && subMesh.effect.isReady()) {
      this._opacityTexture = null; // as Babylon leaves it for these, for the draw that follows
      return true;
    }
    const ready = super.isReady(subMesh, useInstances, isTransparent);
    if (plain && ready && subMesh.effect) this.known.set(subMesh, subMesh.effect);
    return ready;
  }
}

/** What of a mesh its shader and the state it is drawn with depend on, besides its material. */
const makes = new WeakMap<Mesh, string>();
const makeOf = (mesh: Mesh) => {
  let make = makes.get(mesh);
  if (make === undefined) {
    make = `${mesh.sideOrientation}/${mesh.getWorldMatrix().determinant() < 0}/${mesh.getVerticesDataKinds().sort().join()}`;
    makes.set(mesh, make);
  }
  return make;
};

/**
 * A map of many still meshes, drawn a group at a time: those alike but for their buffers and place. Babylon
 * does all its work for the first of each group only; the rest follow with all of that still bound. A map drawn
 * mesh by mesh, over a city some 500, made that one frame half as long again, or more.
 */
class SceneryShadow extends DepthShadow {
  /** Depths of 2 bytes, not 4, for maps this large: 50 MB less for the three. Steps of 2 to 10 cm, within the bias. */
  protected override _createTargetRenderTexture() {
    super._createTargetRenderTexture();
    if (this._scene.getEngine()._features.supportDepthStencilTexture) this._shadowMap!.createDepthStencilTexture(Constants.LESS, true, false, 1, Constants.TEXTUREFORMAT_DEPTH16);
  }

  /** Whether any of a cell of trees (treeCells.ts) can be in the map as it now is. */
  inMap: (cell: TreeCell) => boolean = () => true;
  /** The rest of its group, by the first. */
  private readonly groups = new Map<AbstractMesh, Mesh[]>();
  private readonly runs = new Map<Geometry, { mesh: Mesh; starts: number[]; counts: number[] }>();

  /** Has the map draw these. */
  setCasters(casters: readonly AbstractMesh[]) {
    const firsts = new Map<string, Mesh[]>(), list: AbstractMesh[] = [];
    this.groups.clear();
    for (const mesh of casters) {
      if (!(mesh instanceof Mesh) || mesh.subMeshes?.length !== 1 || mesh.skeleton || mesh.morphTargetManager || !mesh.geometry) { list.push(mesh); continue; }
      const key = `${mesh.material?.uniqueId}/${mesh.hasThinInstances}/${makeOf(mesh)}`, rest = firsts.get(key);
      if (rest) { rest.push(mesh); continue; }
      const own: Mesh[] = [];
      firsts.set(key, own);
      this.groups.set(mesh, own);
      list.push(mesh);
    }
    this.getShadowMap()!.renderList = list;
  }

  protected override _renderSubMeshForShadowMap(subMesh: SubMesh, isTransparent?: boolean) {
    drawOnly(this.inMap, () => { this.renderGroup(subMesh, isTransparent); });
  }

  private renderGroup(subMesh: SubMesh, isTransparent?: boolean) {
    super._renderSubMeshForShadowMap(subMesh, isTransparent);
    const rest = this.groups.get(subMesh.getMesh()), { effect } = subMesh, engine = this._scene.getEngine() as ThinEngine;
    // Not drawn, its shader not ready: Babylon has the map drawn again.
    if (!rest?.length || !effect || subMesh._renderId !== this._scene.getRenderId()) return;
    const copies = subMesh.getMesh().hasThinInstances;
    for (const mesh of rest) {
      const { geometry } = mesh; // none: disposed of since
      if (!geometry || mesh.hasThinInstances !== copies) continue;
      const { indexStart, indexCount } = mesh.subMeshes[0];
      if (isPooled(geometry)) {
        let runs = this.runs.get(geometry);
        if (!runs) this.runs.set(geometry, runs = { mesh, starts: [], counts: [] });
        runs.starts.push(indexStart);
        runs.counts.push(indexCount);
        continue;
      }
      effect.setMatrix('world', mesh.getWorldMatrix());
      const cells = cellsOf(mesh);
      if (cells) { drawCells(mesh, cells, effect, engine, Constants.MATERIAL_TriangleFillMode); continue; }
      geometry._bind(effect);
      engine.drawElementsType(Constants.MATERIAL_TriangleFillMode, indexStart, indexCount, copies ? mesh.thinInstanceCount : 0);
    }
    for (const [geometry, { mesh, starts, counts }] of this.runs) {
      effect.setMatrix('world', mesh.getWorldMatrix());
      geometry._bind(effect);
      drawRuns(engine, geometry, Int32Array.from(starts), Int32Array.from(counts), starts.length);
    }
    this.runs.clear();
    engine.unbindInstanceAttributes();
  }
}

interface Shade {
  map: RenderTargetTexture;
  size: number;
  /** From the world to the map's clip space, as it was last drawn; not drawn yet: undefined. */
  matrix: Matrix | undefined;
}
/** A scene's maps, one per tier, and where they are from this origin of the shaders' positions. */
interface Shades {
  tiers: Shade[];
  origin: Vector3;
  matrices: Matrix[];
  /** Where a place is as the sun sees it, m; and what to add in each map's own measure (PER_METRE). */
  place: Matrix;
  from: Vector3[];
  /** Another number whenever the matrices change; undefined: to be worked out again. */
  stamp: number | undefined;
}
/** Each scene's, while it has them. */
const shades = new WeakMap<Scene, Shades>();
let stamps = 0;

/** A map's clip space by the metre, across and in depth. */
const PER_METRE = TIERS.map(({ reach }) => [1 / reach, 1 / reach, 1 / (reach + HEIGHT)]);
/** So far off a map that nothing is in it: for one there is not (yet). */
const NOWHERE = new Vector3(1e6, 1e6, 1e6);

/**
 * The maps are seen from one sun, so one place as it sees it tells that in all: what is left to do for each map in a pixel.
 * Where the sun has moved and they are drawn again, one a frame, those still to come are off for that long.
 */
export function relate({ tiers, matrices, place, from }: Pick<Shades, 'matrices' | 'place' | 'from'> & { tiers: readonly { matrix?: Matrix }[] }) {
  const first = tiers.findIndex(({ matrix }) => matrix);
  if (first >= 0) {
    const [x, y, z] = PER_METRE[first];
    matrices[first].multiplyToRef(Matrix.Scaling(1 / x, 1 / y, 1 / z), place);
  }
  tiers.forEach(({ matrix }, i) => {
    const [x, y, z] = PER_METRE[i], a = matrices[i].m, b = place.m;
    if (matrix) from[i].set(a[12] - x * b[12], a[13] - y * b[13], a[14] - z * b[14]);
    else from[i].copyFrom(NOWHERE);
  });
}

/**
 * Gives a shader no map, while it is still drawn with after the maps went. One made ready only as they did never had any:
 * its sampler would still be on the first unit, with a picture of another kind, and WebGL draws nothing then.
 */
export function giveNoMap(effect: Effect, sampler: string) {
  effect.setDepthStencilTexture(sampler, null);
  const unit = effect.getSamplers().indexOf(sampler);
  if (unit >= 0) effect.setInt(sampler, unit);
}

/** Multiplies the scenery's shade into the sun's other shadow (the aircraft's). */
class ReceiveShade extends MaterialPluginBase {
  /** The buffer last written and the matrices it was given (Shades.stamp). */
  private sent: { ubo?: UniformBuffer; stamp?: number } = {}; // changed in place: no garbage per mesh drawn

  private readonly casts: boolean | string;
  /** Fewer looks a pixel (shadeAt), for a weak GPU. */
  private readonly quick: boolean;

  constructor(material: StandardMaterial, casts: boolean | string) {
    super(material, 'SceneryShade', 230, { SCENERY_SHADE: false, SCENERY_CASTS: false, SCENERY_CASTS_PARTLY: false, SCENERY_QUICK: false, ...Object.fromEntries(SIZES.map((name) => [name, 1])) });
    this.quick = isWeakMobileGpu((material.getScene().getEngine() as Engine).getGlInfo?.().renderer);
    this.casts = casts;
    this.registerForExtraEvents = true; // for hardBindForSubMesh
    this._enable(true);
  }

  override getClassName() { return 'SceneryShade'; }
  override prepareDefines(defines: Record<string, unknown>, scene: Scene, mesh: AbstractMesh) {
    defines.SCENERY_SHADE = shades.has(scene) && showsShade(mesh);
    defines.SCENERY_CASTS = !!this.casts;
    defines.SCENERY_CASTS_PARTLY = typeof this.casts === 'string';
    defines.SCENERY_QUICK = this.quick;
    SIZES.forEach((name, i) => { defines[name] = shades.get(scene)?.tiers[i].size ?? 1; });
    this.sent.ubo = this.sent.stamp = undefined; // the buffer may be laid out again, empty
  }
  override getSamplers(samplers: string[]) { samplers.push(...SAMPLERS); }
  override getUniforms() {
    const ubo = [
      { name: 'shadePlace', size: 16, type: 'mat4' },
      ...TIERS.map((_, i) => ({ name: `shadeFrom${i}`, size: 3, type: 'vec3' })),
    ];
    const declared = `#ifdef SCENERY_SHADE\n${ubo.map(({ name, type }) => `uniform ${type} ${name};`).join('\n')}\n#endif`;
    return { ubo, vertex: declared, fragment: declared };
  }
  // Hard: for frozen materials too, as the matrices follow the floating origin. Called for every
  // mesh drawn: what is the same for all is worked out, and sent to the material's buffer, once.
  override hardBindForSubMesh(ubo: UniformBuffer, scene: Scene, _engine: Engine, subMesh: SubMesh) {
    const now = shades.get(scene);
    // Shader positions are relative to the floating origin (scene.ts).
    if (now && (now.stamp === undefined || !now.origin.equals(scene.floatingOriginOffset))) {
      now.origin.copyFrom(scene.floatingOriginOffset);
      const { x, y, z } = now.origin;
      now.tiers.forEach(({ matrix }, i) => {
        Matrix.TranslationToRef(x, y, z, now.matrices[i]);
        if (matrix) now.matrices[i].multiplyToRef(matrix, now.matrices[i]);
      });
      relate(now);
      now.stamp = ++stamps;
    }
    const send = !ubo.useUbo || !now || this.sent.ubo !== ubo || this.sent.stamp !== now.stamp;
    if (send) { this.sent.ubo = ubo; this.sent.stamp = now?.stamp; }
    if (send && now) ubo.updateMatrix('shadePlace', now.place);
    for (let i = 0; i < TIERS.length; i++) {
      // None: just gone; until its new shader is ready, the old one is still drawn with.
      const shade = now?.tiers[i];
      if (send) ubo.updateVector3(`shadeFrom${i}`, now ? now.from[i] : NOWHERE);
      const { effect } = subMesh;
      if (shade) effect?.setDepthStencilTexture(SAMPLERS[i], shade.map);
      else if (effect) giveNoMap(effect, SAMPLERS[i]);
    }
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    // Where a pixel is in the maps, and for what casts which way is off its surface there: handed on by the corners, as
    // both go straight from one to the next. Worked out in each pixel, map by map, it cost a tablet more than the looks.
    if (shaderType === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: `
#ifdef SCENERY_SHADE
varying highp vec3 vShadeAt;
#ifdef SCENERY_CASTS
varying highp vec3 vShadeOff;
#endif
#endif`,
      CUSTOM_VERTEX_MAIN_END: `
#ifdef SCENERY_SHADE
vShadeAt = (shadePlace * vec4(vPositionW, 1.0)).xyz;
#ifdef SCENERY_CASTS
vShadeOff = mat3(shadePlace) * normalize(vNormalW)${typeof this.casts === 'string' ? ` * (${this.casts} ? 1.0 : 0.0)` : ''};
#endif
#endif`,
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef SCENERY_SHADE
varying highp vec3 vShadeAt;
#ifdef SCENERY_CASTS
varying highp vec3 vShadeOff;
#endif
${TIERS.map((_, i) => `uniform highp sampler2DShadow shadeMap${i};`).join('\n')}
// How much of the sun gets there. size: the map's, px.
#ifdef SCENERY_QUICK
// Without weights, which cost a Mali-G52 more than the looks: four, as far apart as to soften an edge as much as those below.
mediump float shadeAt(highp vec3 at, highp sampler2DShadow map, highp float size) {
  highp vec3 a = 0.5 * at + 0.5, b = a;
  a.xy -= 0.625 / size;
  b.xy += 0.625 / size;
  return dot(vec4(textureLod(map, a, 0.0), textureLod(map, vec3(b.x, a.yz), 0.0), textureLod(map, vec3(a.x, b.yz), 0.0), textureLod(map, b, 0.0)), vec4(0.25));
}
// The wider maps, 300 m off and more, where a pixel of theirs is about one on the screen: two, corner to corner.
mediump float shadeFar(highp vec3 at, highp sampler2DShadow map, highp float size) {
  highp vec3 a = 0.5 * at + 0.5, b = a;
  a.xy -= 0.625 / size;
  b.xy += 0.625 / size;
  return 0.5 * (textureLod(map, a, 0.0) + textureLod(map, b, 0.0));
}
#else
// Babylon's computeShadowWithPCF3, four looks weighed over 3 x 3 pixels, without
// what a map seen from the sun has no need of, and with half precision for all but the places.
mediump float shadeAt(highp vec3 at, highp sampler2DShadow map, highp float size) {
  highp vec2 pixel = (0.5 * at.xy + 0.5) * size + 0.5, corner = floor(pixel) - 0.5;
  highp float z = 0.5 * at.z + 0.5;
  mediump vec2 in1 = pixel - floor(pixel), w0 = 3.0 - 2.0 * in1, w1 = 1.0 + 2.0 * in1;
  highp vec2 a = (corner + ((2.0 - in1) / w0 - 1.0)) / size, b = (corner + (in1 / w1 + 1.0)) / size;
  mediump vec4 lit = vec4(textureLod(map, vec3(a, z), 0.0), textureLod(map, vec3(b.x, a.y, z), 0.0), textureLod(map, vec3(a.x, b.y, z), 0.0), textureLod(map, vec3(b, z), 0.0));
  return dot(lit, vec4(w0.x, w1.x, w0.x, w1.x) * vec4(w0.yy, w1.yy)) / 16.0;
}
#define shadeFar shadeAt
#endif
#endif
mediump float sceneryShade() {
#ifdef SCENERY_SHADE
  mediump float lit = 0.0, left = 1.0; // the share of the wider maps
${TIERS.map(({ reach, step, trees }, i) => `
${trees ? '' : '#if !defined(SCENERY_CASTS) || defined(SCENERY_CASTS_PARTLY)'}
  if (left > 0.0${trees ? '' : '\n#ifdef SCENERY_CASTS_PARTLY\n    && dot(vShadeOff, vShadeOff) < 0.5\n#endif\n  '}) {
    highp vec3 at = vShadeAt;
#ifdef SCENERY_CASTS
    at += vShadeOff * (${(OFF * 2 * reach).toFixed(1)} / float(SCENERY_SIZE${i}));
#endif
    at = at * vec3(${PER_METRE[i].map((v) => v.toExponential(9)).join(', ')}) + shadeFrom${i};
    mediump float edge = max(abs(at.x), abs(at.y));
    if (edge < 1.0) {
      mediump float share = left * (1.0 - smoothstep(${(1 - step / reach).toFixed(3)}, 1.0, edge));
      lit += share * ${i ? 'shadeFar' : 'shadeAt'}(at, shadeMap${i}, float(SCENERY_SIZE${i}));
      left -= share;
    }
  }
${trees ? '' : '#endif'}`).join('')}
  return lit + left;
#else
  return 1.0;
#endif
}`,
      // Only the sun has a shadow map of its own, always read by this function (sun.ts).
      // Not looked up where its light does not fall anyway, as on every wall that faces away: 8% of the GPU's work over downtown Boston on an S21 Ultra.
      '!shadow=computeShadowWithPCF3\\(': `
#ifndef SPECULARTERM
if (info.diffuse.g > 0.0)
#endif
shadow=sceneryShade()*computeShadowWithPCF3(`,
      // What is far from the aircraft is drawn without the sun's own map (aircraftShade.ts): the same, in its light.
      '!info=computeLighting\\([^;]*;': `$0
#if defined(SCENERY_SHADE) && !defined(SHADOWS)
if (info.diffuse.g > 0.0) {
  mediump float shade = sceneryShade();
  info.diffuse *= shade;
#ifdef SPECULARTERM
  info.specular *= shade;
#endif
}
#endif`,
    };
  }
}

/**
 * Shows the scenery's shadows on this material; casts: whether what it is on casts some itself
 * (Casters) or lies on what does; where only part of it does, which, as a test in the vertex shader
 * (of `normal`, say). Call before it is first drawn.
 */
export function receiveShade(material: StandardMaterial, casts: boolean | string) {
  new ReceiveShade(material, casts);
}

/** A map of the scenery's depth to draw, seen from the sun. */
function createMap(scene: Scene, { reach, size }: { reach: number; size: number }) {
  // A light that lights nothing, to draw the map from.
  const light = new DirectionalLight(`sceneryShade${reach}`, Vector3.Down(), scene);
  // Not one of the scene's: Babylon's glTF loader has every material make room for as many lights as those,
  // and so each shader made again once a model is in (docs/PERFORMANCE.md, Loading).
  // Off all meshes before it is turned off: Babylon takes a light turned off for one gone, and draws nothing that had it until its new shader is made.
  scene.removeLight(light);
  light.setEnabled(false);
  light.shadowFrustumSize = 2 * reach;
  light.shadowMinZ = 0;
  light.shadowMaxZ = 2 * (reach + HEIGHT);
  const generator = new SceneryShadow(size, light);
  generator.bias = 0.0001; // the rest is OFF's
  const map = generator.getShadowMap()!, engine = scene.getEngine() as Engine;
  map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;

  // The trees that cast are hidden past where others stand for them (vegetation.ts): shown
  // while the map is drawn.
  const hidden: AbstractMesh[] = [];
  // Asking whether the map is ready can bind it too, so these nest: the list grows, never starts
  // again (the streamed world's stood in sight for good, white crosses in its trees).
  const showAll = () => {
    for (const mesh of map.renderList!) {
      if (mesh.isEnabled(false)) continue;
      hidden.push(mesh);
      mesh.setEnabled(true);
    }
  };
  const hideAgain = () => { for (const mesh of hidden.splice(0)) mesh.setEnabled(false); };
  map.onBeforeBindObservable.add(() => {
    showAll();
    scene.customLODSelector = (mesh) => mesh;
  });
  map.onAfterUnbindObservable.add(() => {
    hideAgain();
    scene.customLODSelector = undefined!;
  });
  const own = {
    map, light, generator,
    /** The rows of pixels to draw, and no others: the first and how many; undefined: all. */
    rows: undefined as [from: number, count: number] | undefined,
    /** Called once those are drawn. */
    done: () => {},
    isReady() {
      own.rows = undefined; // this calls as drawing does
      own.done = () => {};
      showAll();
      const ready = map.isReadyForRendering();
      hideAgain();
      return ready;
    },
    draw() {
      map.resetRefreshCounter();
      if (!scene.customRenderTargets.includes(map)) scene.customRenderTargets.unshift(map);
    },
    dispose() {
      const i = scene.customRenderTargets.indexOf(map);
      if (i >= 0) scene.customRenderTargets.splice(i, 1);
      generator.dispose();
      light.dispose();
    },
  };
  map.onBeforeRenderObservable.add(() => { if (own.rows) engine.enableScissor(0, own.rows[0], size, own.rows[1]); }); // before it is cleared
  map.onAfterRenderObservable.add(() => {
    if (own.rows) engine.disableScissor();
    own.done();
  });
  return own;
}

/** One of the maps round the camera, or two in turns: the one shown, and the one being drawn over some frames. */
function createTier(scene: Scene, sun: DirectionalLight, { reach, step, size: wanted, trees, parts = 1 }: typeof TIERS[number]) {
  const size = Math.min(wanted, scene.getEngine().getCaps().maxRenderTextureSize);
  const pixel = (2 * reach) / size;
  let front = createMap(scene, { reach, size }), back: typeof front | undefined;
  const shade: Shade = { map: front.map, size, matrix: undefined };

  const middle = new Vector3(Infinity, 0, 0), view = new Matrix(), seen = new Vector3();
  let drawn = NaN, last = 0;
  /** What is left of a map drawn in parts: how many are done, and what is in it. */
  let going: { to: typeof front; done: number; list: AbstractMesh[]; spans: number[]; m: Float64Array; x: number; y: number } | undefined;

  /** Has the next part drawn: a strip of the map, and of its casters those over that. */
  function drawPart({ to, done, list, spans, m, x, y }: NonNullable<typeof going>, of: number) {
    const tall = (2 * reach) / of, low = of > 1 ? y - reach + done * tall : y - reach, high = low + tall;
    to.generator.inMap = (c) => {
      const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, cz = (c.z0 + c.z1) / 2, wide = cx - c.x0, tall = cy - c.y0, deepest = cz - c.z0;
      const at = (k: number) => cx * m[k] + cy * m[k + 4] + cz * m[k + 8], round = (k: number) => pixel + wide * Math.abs(m[k]) + tall * Math.abs(m[k + 4]) + deepest * Math.abs(m[k + 8]);
      if (Math.abs(at(0) - x) >= reach + round(0)) return false;
      const up = at(1), by = round(1);
      return up + by > low && up - by < high;
    };
    to.generator.setCasters(of > 1 ? list.filter((mesh, i) => spans[2 * i] - pixel < high && spans[2 * i + 1] + pixel > low && !mesh.isDisposed()) : list);
    to.rows = of > 1 ? [done * size / of, size / of] : undefined;
    to.done = () => {
      if (done + 1 < of) return;
      if (to !== front) { back = front; front = to; }
      shade.map = to.map;
      shade.matrix = to.generator.getTransformMatrix().clone();
      shades.get(scene)!.stamp = undefined;
    };
    to.draw();
  }

  return {
    shade,
    /** Draws the map again if it must, or the next part of it; whether it does. */
    update(casters: () => Known | undefined, version: number, eye: Vector3, ground: (x: number, z: number) => number, inParts: boolean, now: number) {
      if (going) {
        drawPart(going, parts);
        if (++going.done === parts) going = undefined;
        return true;
      }
      if (!inParts && back) { // 48 MB
        back.dispose();
        back = undefined;
      }
      const far = Math.hypot(eye.x - middle.x, eye.z - middle.z);
      if (far <= step && (drawn === version || now - last < AGAIN) && front.light.direction.equals(sun.direction)) return false;
      const found = casters();
      if (!found) return true;
      // The middle to a whole pixel, so the shadows' edges stay where they were.
      const at = new Vector3(eye.x, ground(eye.x, eye.z), eye.z);
      Matrix.LookAtLHToRef(Vector3.Zero(), sun.direction, Vector3.Up(), view);
      Vector3.TransformCoordinatesToRef(at, view, seen);
      const { x, y, z } = seen, m = Float64Array.from(view.m), { meshes, buildings, balls, ...shown } = found, deep = reach + HEIGHT, list: AbstractMesh[] = [], spans: number[] = [];
      for (let i = 0, o = 0, end = trees ? meshes.length : buildings; i < end; i++, o += 4) {
        const bx = balls[o], by = balls[o + 1], bz = balls[o + 2], r = balls[o + 3], up = bx * m[1] + by * m[5] + bz * m[9];
        if (Math.abs(bx * m[0] + by * m[4] + bz * m[8] - x) < reach + r && Math.abs(up - y) < reach + r
          && Math.abs(bx * m[2] + by * m[6] + bz * m[10] - z) < deep + r
          && Math.hypot(bx - eye.x, bz - eye.z) - r <= (i < buildings ? shown.reach : shown.treeReach) && !meshes[i].isDisposed()) {
          list.push(meshes[i]);
          spans.push(up - r, up + r);
        }
      }
      // In parts only while the one shown still serves: not the first, nor after a jump or with another sun.
      const calm = inParts && !!shade.matrix && far < 2 * step && front.light.direction.equals(sun.direction);
      const to = calm && parts > 1 ? back ??= createMap(scene, { reach, size }) : front, { light, generator } = to;
      generator.setCasters(list);
      if (!to.isReady()) return false; // pictures or shaders still loading: the next frame
      seen.set(Math.round(x / pixel) * pixel, Math.round(y / pixel) * pixel, seen.z - reach - HEIGHT);
      Vector3.TransformCoordinatesToRef(seen, view.invert(), light.position);
      light.direction.copyFrom(sun.direction);
      middle.copyFrom(at);
      drawn = found.version;
      last = now;
      const all = { to, done: 0, list, spans, m, x, y };
      if (calm) going = all; // from the next frame: to choose them was this one's share
      else drawPart(all, 1);
      return true;
    },
    dispose() {
      front.dispose();
      back?.dispose();
    },
  };
}

/**
 * The scenery's shadows from this sun, until disposed of. Mark materials dirty after either.
 * sharp: the nearest map twice as fine, and trees in the last too, so they cast past the
 * second's 1.25 km (Ultra).
 */
export function createSceneryShade(scene: Scene, sun: DirectionalLight, sharp: boolean) {
  const last = TIERS.length - 1;
  const tiers = TIERS.map((tier, i) => createTier(scene, sun, !sharp ? tier
    : i === 0 ? { ...tier, size: 2 * tier.size } : i === last ? { ...tier, trees: true } : tier));
  shades.set(scene, {
    tiers: tiers.map((tier) => tier.shade), origin: new Vector3(), matrices: tiers.map(() => new Matrix()),
    place: new Matrix(), from: tiers.map(() => new Vector3()), stamp: undefined,
  });
  let known: Known | undefined, knownAt = 0;
  return {
    /**
     * Each frame: draws again a map that must be, one a frame, the nearest first.
     * casters: all that is to cast; version: another number (across fields too) whenever that changes;
     * inParts: the large one over some frames (TIERS), and what each needs looked up in the frame before it is drawn.
     */
    update(casters: () => Casters, version: number, eye: Vector3, ground: (x: number, z: number) => number, inParts = false, now = performance.now()) {
      const all = () => {
        if (known?.version === version || (inParts && known && now - knownAt < AGAIN)) return known;
        known = know(casters(), version);
        knownAt = now;
        return inParts ? undefined : known; // 3 ms of a headset's for a city
      };
      tiers.some((tier) => tier.update(all, version, eye, ground, inParts, now));
    },
    dispose() {
      shades.delete(scene);
      for (const tier of tiers) tier.dispose();
    },
  };
}
