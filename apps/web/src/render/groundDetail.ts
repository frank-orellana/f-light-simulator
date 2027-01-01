// The ground close up: grass blades, dirt and pebbles, the stones in asphalt and concrete. One
// small picture that repeats (public/ground/detail.png, drawn by asset-pipeline's
// models/ground.ts: a pattern in each colour channel, how light or dark the ground is there)
// over the colour the ground has anyway, a photo's or a plain one. Its mean is one half, so far
// away, where its mipmaps average it out, it changes nothing and cannot shimmer. Made-up ground
// also gets broad patches of drier grass and bare dirt, and dirt on its steep sides.
// The aerial photos' own shader (groundMaterial.ts) uses the same patterns, and so does the world's ground
// beyond the map's own (worldTerrain.ts), whose tiles near the camera get them.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { isWeakMobileGpu } from '@f-light/core/gpu';
import type { SceneryDetail } from '@f-light/core/settings';

const FILE = 'ground/detail.png';
/** Metres a photo's two patterns cover, and how each is turned: its own way, so where one repeats another does not. */
const NEAR_SIZE = 2.6, BROAD_SIZE = 13;
const turnOf = (size: number) => size * 1.7;
/** The same two on rock too steep to be seen from above (its normal points up less than STEEP: from 46 degrees), laid along it and by height, drawn out sideways
 *  as rock lies in layers, and larger: walls are seen from further away. All repeat within WALL_REPEAT. */
const STEEP = 0.7, WALL_NEAR = 5.2, WALL_BROAD = 26, WALL_REPEAT = 52;

const textures = new WeakMap<Scene, Texture>();
/** The scene's one copy, kept as long as the scene: every field uses it. */
export function detailTexture(scene: Scene): Texture {
  let texture = textures.get(scene);
  if (!texture) {
    texture = new Texture(FILE, scene);
    // Seen at a slant nearly always: at 1 it smears. At 8 it took 2 ms more a frame on an S21 Ultra,
    // High, for a little more in the middle distance (docs/PERFORMANCE.md). Ultra raises it (scene.ts).
    texture.anisotropicFilteringLevel = 2;
    textures.set(scene, texture);
  }
  return texture;
}

/** What the shaders share. at: metres on the map; detailOn: 1 once the picture has loaded; DETAIL_LEAN: on Low, plain ground reads the picture less. */
export const DETAIL_SHADER = /* glsl */ `
// The three patterns, -0.5..0.5: grass, dirt, paving. size: metres the picture covers.
// Each size is turned its own way, so where one repeats another does not.
vec3 groundPattern(vec2 at, float size, float blur) {
  float turn = size * 1.7;
  float c = cos(turn), s = sin(turn);
  return (texture2D(groundDetail, vec2(at.x * c - at.y * s, at.x * s + at.y * c) / size, blur).rgb - 0.5) * detailOn;
}
// A photo's ground: the pattern its colour suggests, blades where it is green, dirt and stones where it is not, and paving
// where it is grey. near, broad: the patterns there, NEAR_SIZE and BROAD_SIZE wide (clods and tufts: what is left of it
// from the chase view). No blades on tan or pale ground: that wide, they are a net of lines half a metre long on bare rock.
// Straight ramps, not smoothstep: each was a tenth of a millisecond on a tablet's graphics chip.
float ramp(float from, float to, float x) { return clamp((x - from) / (to - from), 0.0, 1.0); }
vec3 patternedPhoto(vec3 colour, vec3 near, vec3 broad, float amount) {
  float most = max(colour.r, max(colour.g, colour.b)), least = min(colour.r, min(colour.g, colour.b));
  float tint = ramp(0.05, 0.14, (most - least) / max(most, 0.05)), green = ramp(0.0, 0.05, colour.g - colour.r) * tint;
  float light = mix(near.b * 0.5, near.g * 0.8 + broad.g * 0.55, tint);
  // Green grass differs in hue too: its light blades are straw, its shade is a deep green, and patches of it are drier.
  // Its mean is nothing in each colour, so from afar a lawn is as green as its photo.
  vec3 blades = (near.r * 1.05 + broad.r * 0.4) * vec3(1.12, 1.0, 1.04) + broad.g * vec3(0.48, 0.36, 0.44);
  return colour * (1.0 + mix(vec3(light), blades, green) * amount);
}
vec3 detailedPhoto(vec3 colour, vec2 at, float amount) {
  return patternedPhoto(colour, groundPattern(at, ${NEAR_SIZE.toFixed(1)}, 0.0), groundPattern(at, ${BROAD_SIZE.toFixed(1)}, 0.0), amount);
}
// Where on a wall a point is, by the side it faces most. The pattern is read once for walls and level ground alike, so a wall costs
// no more; where one goes over into the other, or a wall turns a corner, the jump blurs it away for a pixel or two, and no edge shows.
vec2 onWall(vec3 at, vec3 up) { return (abs(up.x) > abs(up.z) ? at.zy : at.xy) * vec2(0.5, 1.0); }
// How much of it shows: none on a skirt below level ground (level: 0), which stands upright, and all on a wall, however upright, and what hangs from it.
float upright(vec3 up, float level) { return up.y < ${STEEP.toFixed(2)} ? 1.0 : level; }
vec2 turnedBy(vec2 at, float size) {
  float turn = size * 1.7, c = cos(turn), s = sin(turn);
  return vec2(at.x * c - at.y * s, at.x * s + at.y * c) / size;
}
// A photo's ground from above, and its walls from the side. nearAt, broadAt: where the patterns are on level ground; at: metres, for walls.
vec3 patternedGround(vec3 colour, vec2 nearAt, vec2 broadAt, vec3 at, vec3 up, float amount) {
  bool steep = up.y < ${STEEP.toFixed(2)};
  vec2 wall = onWall(at, up);
  vec3 near = texture2D(groundDetail, steep ? wall / ${WALL_NEAR.toFixed(1)} : nearAt).rgb - 0.5;
  vec3 broad = texture2D(groundDetail, steep ? wall / ${WALL_BROAD.toFixed(1)} : broadAt).rgb - 0.5;
  // A wall is rock whatever its colour: its grey is no paving, its green no grass.
  if (steep) return colour * (1.0 + (near.g * 0.8 + broad.g * 1.1) * amount * detailOn);
  return patternedPhoto(colour, near, broad, amount * detailOn);
}
vec3 detailedGround(vec3 colour, vec3 at, vec3 up, float amount) {
  return patternedGround(colour, turnedBy(at.xz, ${NEAR_SIZE.toFixed(1)}), turnedBy(at.xz, ${BROAD_SIZE.toFixed(1)}), at, up, amount);
}
`;

type Kind = 'grass' | 'paving';

class GroundDetail extends MaterialPluginBase {
  private readonly texture: Texture;
  private readonly kind: Kind;
  private readonly strength: number;
  private readonly lean: boolean;

  constructor(material: StandardMaterial, texture: Texture, kind: Kind, strength: number, lean: boolean) {
    super(material, 'GroundDetail', 205, { GROUND_DETAIL: false, GROUND_GRASS: false, DETAIL_LEAN: false });
    this.texture = texture;
    this.kind = kind;
    this.strength = strength;
    this.lean = lean;
    this._enable(true);
  }

  override getClassName() { return 'GroundDetail'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.GROUND_DETAIL = true;
    defines.GROUND_GRASS = this.kind === 'grass';
    defines.DETAIL_LEAN = this.lean;
  }
  override getSamplers(samplers: string[]) { samplers.push('groundDetail'); }
  override getUniforms() {
    return {
      ubo: [
        { name: 'detailOrigin', size: 3, type: 'vec3' },
        { name: 'detailOn', size: 1, type: 'float' },
        { name: 'detailStrength', size: 1, type: 'float' },
      ],
      fragment: `#ifdef GROUND_DETAIL
uniform vec3 detailOrigin;
uniform float detailOn;
uniform float detailStrength;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer, scene: Scene) {
    ubo.updateVector3('detailOrigin', scene.floatingOriginOffset);
    ubo.updateFloat('detailOn', this.texture.isReady() ? 1 : 0);
    ubo.updateFloat('detailStrength', this.strength);
    ubo.setTexture('groundDetail', this.texture);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef GROUND_DETAIL
uniform sampler2D groundDetail;
${DETAIL_SHADER}
vec3 detailedGrass(vec3 colour, vec2 at, float steep) {
  vec3 near = groundPattern(at, 2.6, 0.0);
#ifdef DETAIL_LEAN
  vec3 broad = vec3(0.0);
  float patches = groundPattern(at, 230.0, 2.0).g * 1.4;
#else
  vec3 broad = groundPattern(at, 13.0, 0.5);
  float patches = groundPattern(at, 170.0, 2.0).g + groundPattern(at, 610.0, 2.0).g;
#endif
  float dry = smoothstep(-0.1, 0.45, patches + broad.g * 0.3);
  vec3 grass = mix(colour, vec3(0.42, 0.45, 0.2), 0.12 + dry * 0.48 * detailOn) * (1.0 + near.r * 0.95 + broad.r * 0.45);
  float bare = max(smoothstep(0.5, 0.62, patches + broad.g * 0.35 + near.g * 0.2),
    smoothstep(0.045, 0.075, steep + (broad.g + near.g) * 0.02));
  vec3 dirt = vec3(0.36, 0.32, 0.22) * (1.0 + near.g * 0.8 + broad.g * 0.5);
  return mix(grass, dirt, bare * detailOn);
}
vec3 detailedPaving(vec3 colour, vec2 at) {
  float stones = groundPattern(at, 1.6, 0.0).b * 0.6;
#ifndef DETAIL_LEAN
  stones += groundPattern(at, 70.0, 3.0).r * 0.6; // wear
#endif
  return colour * (1.0 + stones * detailStrength);
}
#endif`,
      // Shader positions are relative to the floating origin (scene.ts); the ground is not.
      // A slab's sides would show the pattern as streaks: they stay plain.
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
#ifdef GROUND_DETAIL
  {
    vec2 at = vPositionW.xz + detailOrigin.xz;
#ifdef GROUND_GRASS
    diffuseColor = detailedGrass(diffuseColor, at, 1.0 - normalW.y);
#else
    if (normalW.y > 0.5) diffuseColor = detailedPaving(diffuseColor, at);
#endif
  }
#endif`,
    };
  }
}

/** Gives a plain material the ground's detail; it may be frozen: what the floating origin moves is bound all the same, once a frame and camera. strength: of paving, 1 for asphalt. */
export function detailGround(material: StandardMaterial, scenery: SceneryDetail, kind: Kind, strength = 1) {
  new GroundDetail(material, detailTexture(material.getScene()), kind, strength, scenery === 'low');
}

/**
 * The world's ground keeps its whole detail this far from the eye and has none past the end, m: no edge shows where a tile
 * goes without. Nearer on a weak tablet's or phone's chip, which has under a millisecond to spare for all of it on High.
 */
const REACH = { whole: 500, end: 1000 }, REACH_WEAK = { whole: 50, end: 100 };
const reaches = new WeakMap<AbstractEngine, typeof REACH>();
function reachOf(engine: AbstractEngine) {
  let reach = reaches.get(engine);
  if (!reach) reaches.set(engine, reach = isWeakMobileGpu((engine as Engine).getGlInfo?.().renderer) ? REACH_WEAK : REACH);
  return reach;
}
/** GLSL: 1 up to the first distance, 0 from the second, by the distance's square, which needs no root. */
const fade = ({ whole, end }: typeof REACH) => `clamp(${(end ** 2 / (end ** 2 - whole ** 2)).toFixed(6)} - far * ${(1 / (end ** 2 - whole ** 2)).toExponential(6)}, 0.0, 1.0)`;

/**
 * The detail of the world's tiles (worldTerrain.ts): as a map's own photo ground has it, only on tiles near the eye.
 * Tens of kilometres from the map's middle a place in metres is no finer than the blades (2 mm at 20 km), so the
 * shader gets where the patterns are at the floating origin, worked out here, and only adds to that.
 */
class WorldDetail extends MaterialPluginBase {
  private readonly texture: Texture;
  constructor(material: StandardMaterial, texture: Texture) {
    super(material, 'WorldDetail', 205, { WORLD_DETAIL: false }); // after the water (worldWater.ts, 190)
    this.texture = texture;
    this.registerForExtraEvents = true; // hardBindForSubMesh: a frozen material's too
    this._enable(true);
  }
  override getClassName() { return 'WorldDetail'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.WORLD_DETAIL = true; }
  override getSamplers(samplers: string[]) { samplers.push('groundDetail'); }
  override getUniforms() { return { externalUniforms: ['detailOn', 'detailTile', 'detailFrom', 'detailWall'] }; }
  override hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
    const { effect } = subMesh, { x, y, z } = scene.floatingOriginOffset;
    if (!effect) return;
    const [a, b] = patternFrom(x, z, NEAR_SIZE), [c, d] = patternFrom(x, z, BROAD_SIZE);
    effect.setTexture('groundDetail', this.texture);
    effect.setFloat('detailOn', this.texture.isReady() ? 1 : 0);
    effect.setFloat4('detailFrom', a, b, c, d);
    effect.setFloat3('detailWall', x % WALL_REPEAT, y % WALL_REPEAT, z % WALL_REPEAT);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    // None on the skirts between tiles, where it would show as a dotted line: their lower corners' normals are
    // short (core groundBuilder.ts), and it is gone a few centimetres down. Told apart in each pixel, by the slope
    // of its triangle, it was a third of what the detail cost a tablet.
    if (shaderType === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: `
#ifdef WORLD_DETAIL
varying float detailHere;
#endif`,
      CUSTOM_VERTEX_MAIN_END: `
#ifdef WORLD_DETAIL
  detailHere = 1.0 - 200.0 * max(0.99 - length(normal), 0.0);
#endif`,
    };
    const reach = reachOf(this._material.getScene().getEngine());
    const turned = (size: number, from: string) => {
      const c = Math.cos(turnOf(size)).toFixed(9), s = Math.sin(turnOf(size)).toFixed(9);
      return `vec2(at.x * ${c} - at.y * ${s}, at.x * ${s} + at.y * ${c}) / ${size.toFixed(1)} + ${from}`;
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef WORLD_DETAIL
uniform sampler2D groundDetail;
uniform float detailOn;
uniform float detailTile;
uniform vec4 detailFrom;
varying float detailHere;
uniform vec3 detailWall;
${DETAIL_SHADER}
#endif`,
      // One answer for a whole tile, so what the slopes across the picture are is still known inside.
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
#ifdef WORLD_DETAIL
  if (detailTile * detailOn > 0.0) {
    vec3 away = vPositionW - vEyePosition.xyz;
    float far = dot(away, away);
    if (far < ${(reach.end ** 2).toFixed(1)}) {
      vec2 at = vPositionW.xz;
      float amount = (1.0 - groundWet) * clamp(detailHere, 0.0, 1.0) * ${fade(reach)};
      baseColor.rgb = patternedGround(baseColor.rgb, ${turned(NEAR_SIZE, 'detailFrom.xy')}, ${turned(BROAD_SIZE, 'detailFrom.zw')}, vPositionW + detailWall, normalW, amount);
    }
  }
#endif`,
    };
  }
}

/** Where in a pattern (its share of the picture, 0..1) a place on the map is. */
export function patternFrom(x: number, z: number, size: number): [number, number] {
  const c = Math.cos(turnOf(size)), s = Math.sin(turnOf(size)), u = (x * c - z * s) / size, v = (x * s + z * c) / size;
  return [u - Math.floor(u), v - Math.floor(v)];
}

/** Gives a material of the world's tiles their detail, after its water: then detailTile() as each tile is drawn. */
export function detailWorld(material: StandardMaterial) {
  new WorldDetail(material, detailTexture(material.getScene()));
}

/** As a tile is about to be drawn: whether any of it is near enough for detail. */
export function detailTile(mesh: AbstractMesh, effect: Effect) {
  const { minimumWorld: a, maximumWorld: b } = mesh.getBoundingInfo().boundingBox, scene = mesh.getScene(), eye = scene.activeCamera!.globalPosition;
  const dx = Math.max(a.x - eye.x, eye.x - b.x, 0), dy = Math.max(a.y - eye.y, eye.y - b.y, 0), dz = Math.max(a.z - eye.z, eye.z - b.z, 0);
  effect.setFloat('detailTile', dx * dx + dy * dy + dz * dz < reachOf(scene.getEngine()).end ** 2 ? 1 : 0);
}
