// The ground's look on maps with aerial photos (FieldMap.imagery): each photo covers a square,
// the sharper ones drawn over the wider; beyond them, plain grass. Close to the camera the
// ground's own detail is added (groundDetail.ts), finer than any photo: the eye judges height by it. A wall gets it laid along it; on Ultra (STEEP_ROCK) softly blended round its corners. One material for the
// whole ground (and runway tops), picked by world position, so it is one draw call and the
// photos line up across meshes. Ground at sea level is sea, as on the world's terrain
// (worldTerrain.ts). A standard material whose colour comes from a plugin, so the
// scene's sun, sky and shadows light it like everything else.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { GroundImage } from '@f-light/core/map';
import { HAZE_FROM_EYE } from './haze';
import { BROAD_SIZE, DETAIL_SHADER, detailTexture, NEAR_SIZE, skirtsPlain } from './groundDetail';
import { photoTexture, readPhoto } from './photoTexture';
import { setBack } from './groundOffset';
import { packPhoto } from './packPhoto';
import { reportAsyncError, reportMissing } from '../platform/errors';
import { placeFetch } from '../platform/placeFiles';
import type { WorldWater } from './worldWater';

/** The ground's colours beyond the photos, here and on the world's terrain. */
export const GRASS = new Color3(0.25, 0.45, 0.2);
export const SEA = new Color3(0.17, 0.3, 0.42);
/** Ground at most this high above sea level is sea, m (the terrain tools clamp the sea to 0). */
export const SEA_LEVEL = 0.05;

/** Streamed world-tile imagery covering [-reach, +reach] under the map's own photos. */
export interface WorldBaseTexture {
  texture: Texture;
  reach: number;
  active: () => boolean;
  windows: GroundWindow[];
  /** Two more over a city, on a map with photos of its own, the wider first: between the base and those. */
  sharp: GroundWindow[];
}
/** A square of finer photos that goes with the camera. */
export interface GroundWindow { texture: Texture; x: number; z: number; half: number; ready: boolean }

/** Photos drawn at most; a map with fewer repeats its last. */
const LAYERS = 3;

const definitions = /* glsl */ `
#ifdef PHOTO_GROUND
varying float detailHere;
uniform sampler2D photo0;
uniform sampler2D photo1;
uniform sampler2D photo2;
uniform sampler2D groundDetail;
#ifdef WORLD_BASE
uniform sampler2D worldBase;
#endif
#ifdef SHARP_WINDOW
uniform sampler2D sharpPhoto0;
uniform sampler2D sharpPhoto1;
#endif

${DETAIL_SHADER}
#define NONE 0.002 // less than a step of any colour
float coverage(vec4 s, vec2 at) {
  vec2 d = s.z - abs(at - s.xy);
  return clamp(min(d.x, d.y) / s.w, 0.0, 1.0);
}

vec3 photoLayer(vec3 under, sampler2D image, vec4 s, vec2 at, float shown) {
  if (shown <= 0.0) return under;
  return mix(under, texture2D(image, (at - s.xy + s.z) / (2.0 * s.z)).rgb, shown);
}

// The same from the top down: what is over the rest first, left: how much of what is under it still shows.
void windowUnder(inout vec3 colour, inout float left, sampler2D image, vec4 s, vec2 at) {
  float shown = left > NONE ? coverage(s, at) : 0.0;
  if (shown <= 0.0) return;
  vec4 pixel = texture2D(image, (at - s.xy + s.z) / (2.0 * s.z));
  shown *= pixel.a * left;
  colour += pixel.rgb * shown;
  left -= shown;
}

#ifdef SHARP_WINDOW
vec3 windowLayer(vec3 under, sampler2D image, vec4 s, vec2 at) {
  float shown = coverage(s, at);
  if (shown <= 0.0) return under;
  vec4 pixel = texture2D(image, (at - s.xy + s.z) / (2.0 * s.z));
  return mix(under, pixel.rgb, pixel.a * shown);
}
#endif

#ifdef STEEP_ROCK
// How much ground is a wall, by its normal: from 41 degrees on, wholly from 57. Exactly 0 on the rest.
float steepness(vec3 up) { return 1.0 - smoothstep(0.55, 0.75, up.y); }

// The pattern on a wall, laid along it and by height: from above it would run down it in streaks. Drawn out
// sideways, as rock lies in layers, and larger than on the ground: walls are seen from further away. From the
// south or the west, whichever the wall faces, and both in between.
// The slopes across the picture are given, so that flat ground can skip all of this.
float wallLayer(vec2 at, vec2 across, vec2 down, float size) {
  const mat2 turn = mat2(0.985, 0.174, -0.174, 0.985); // else where it repeats would lie level
  vec3 p = textureGrad(groundDetail, turn * at / size, turn * across / size, turn * down / size).rgb - 0.5;
  return p.g + p.b * 0.5;
}
float wallSide(vec2 at, vec2 across, vec2 down) {
  const vec2 lay = vec2(0.4, 1.0);
  at *= lay; across *= lay; down *= lay;
  return wallLayer(at, across, down, 5.0) * 0.5 + wallLayer(at, across, down, 31.0) * 0.7;
}
float wallPattern(vec3 world, vec3 up, vec3 across, vec3 down) {
  vec2 facing = up.xz * up.xz;
  float east = smoothstep(0.3, 0.7, facing.x / max(facing.x + facing.y, 1e-4)), pattern = 0.0;
  if (east > 0.0) pattern += wallSide(world.zy, across.zy, down.zy) * east;
  if (east < 1.0) pattern += wallSide(world.xy, across.xy, down.xy) * (1.0 - east);
  return pattern * detailOn;
}
#endif

vec3 groundBase(vec3 world) {
  // Sea: at sea level, not below it (skirts hanging below the ground stay grass).
  vec3 base = abs(world.y - sea.w) <= 0.05 ? sea.rgb : grass;
#ifdef WORLD_BASE
  if (worldReach > 0.0) {
    vec2 wuv = (world.xz + worldReach) / (2.0 * worldReach);
    if (wuv.x >= 0.0 && wuv.x <= 1.0 && wuv.y >= 0.0 && wuv.y <= 1.0) {
      vec4 wb = texture2D(worldBase, wuv);
      base = mix(base, wb.rgb, wb.a);
    }
  }
#endif
#ifdef SHARP_WINDOW
  base = windowLayer(base, sharpPhoto0, sharpSquare0, world.xz);
  base = windowLayer(base, sharpPhoto1, sharpSquare1, world.xz);
#endif
  return base;
}

// fromEye: world from the floating origin, which is near the eye. Kilometres from the map's middle a place is known to a quarter of a
// millimetre, as much as a pixel covers beside a small drone: how it goes across the picture is asked of this one.
vec3 groundColour(vec3 world, vec3 fromEye, vec3 up, vec3 eye) {
#ifdef TILE_WINDOWS
  // Some windows extend past the available tiles: alpha shows the coarser ground there. Where the sharpest covers all,
  // which is most of what is near, it is the only one read.
  vec3 colour = vec3(0.0);
  float left = 1.0;
  windowUnder(colour, left, photo2, square2, world.xz);
  windowUnder(colour, left, photo1, square1, world.xz);
  windowUnder(colour, left, photo0, square0, world.xz);
  if (left > NONE) colour += groundBase(world) * left;
#else
  // Skip lower photos only where a sharper layer completely covers them.
  // At the edges keep the original coarse-to-fine blending order.
  vec3 colour = vec3(0.0);
  float top = coverage(square2, world.xz);
  if (top < 1.0) {
    float middle = coverage(square1, world.xz);
    if (middle < 1.0) {
      float bottom = coverage(square0, world.xz);
      if (bottom < 1.0) colour = groundBase(world);
      colour = photoLayer(colour, photo0, square0, world.xz, bottom);
    }
    colour = photoLayer(colour, photo1, square1, world.xz, middle);
  }
  colour = photoLayer(colour, photo2, square2, world.xz, top);
#endif
  float wet = waterMask(world);
  // Not on the skirts between pieces of terrain (terrain.ts): seen through a joint, upright, they
  // would show the pattern sharp among its averaged neighbours, as a dotted line.
  float level = clamp(detailHere, 0.0, 1.0);
#ifdef STEEP_ROCK
  vec3 across = dFdx(fromEye), down = dFdy(fromEye);
  // By the normal, so that a skirt goes with the wall it hangs from. A made edge is upright, the terrain never.
  float steep = steepness(up) * (1.0 - wet) * step(0.02, up.y);
  colour = detailedPhoto(colour, world.xz, (1.0 - wet) * level * (1.0 - steep));
  if (steep > 0.0) colour *= 1.0 + wallPattern(world, up, across, down) * steep;
#else
  vec2 nearAt = turnedBy(world.xz, ${NEAR_SIZE.toFixed(1)}), broadAt = turnedBy(world.xz, ${BROAD_SIZE.toFixed(1)}); // before the branch: the slopes across the picture need them of every pixel
  if (wet < 1.0) colour = patternedGround(colour, nearAt, broadAt, world, up, (1.0 - wet) * upright(up, level));
#endif
  if (wet > 0.01) colour = shadeWater(colour, world, eye, wet);
  return colour;
}
#endif
`;

/** Puts the photos in place of the material's diffuse colour. */
class PhotoGround extends MaterialPluginBase {
  private readonly textures: Texture[];
  /** Each photo's square: centre x, centre z, half side, fade (metres inside its edge where it is fully shown). */
  private readonly squares: Vector4[];
  private readonly grass: Color3;
  /** The sea's colour, and the sea's height in the map's frame (ground there is sea). */
  private readonly sea: Vector4;
  private readonly detail: Texture;
  private readonly worldBase?: WorldBaseTexture;
  private readonly walls: boolean;

  constructor(
    material: StandardMaterial, textures: Texture[], squares: Vector4[], grass: Color3, sea: Vector4, detail: Texture,
    walls: boolean, worldBase?: WorldBaseTexture,
  ) {
    super(material, 'PhotoGround', 200, { PHOTO_GROUND: false, WORLD_BASE: false, SHARP_WINDOW: false, TILE_WINDOWS: false, STEEP_ROCK: false });
    this.textures = textures;
    this.squares = squares;
    this.grass = grass;
    this.sea = sea;
    this.detail = detail;
    this.walls = walls;
    this.worldBase = worldBase;
    this._enable(true);
  }

  override getClassName() { return 'PhotoGround'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.PHOTO_GROUND = true;
    defines.SPECULARTERM = false; // the lights would have every pixel work out a shine that is black
    defines.TILE_WINDOWS = !!this.worldBase?.windows.length;
    defines.WORLD_BASE = !!this.worldBase;
    defines.STEEP_ROCK = this.walls;
    defines.SHARP_WINDOW = !!this.worldBase?.sharp.length;
  }
  override getSamplers(samplers: string[]) {
    samplers.push('photo0', 'photo1', 'photo2', 'groundDetail');
    if (this.worldBase) samplers.push('worldBase');
    if (this.worldBase?.sharp.length) samplers.push('sharpPhoto0', 'sharpPhoto1');
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'square0', size: 4, type: 'vec4' },
        { name: 'square1', size: 4, type: 'vec4' },
        { name: 'square2', size: 4, type: 'vec4' },
        { name: 'sharpSquare0', size: 4, type: 'vec4' },
        { name: 'sharpSquare1', size: 4, type: 'vec4' },
        { name: 'grass', size: 3, type: 'vec3' },
        { name: 'sea', size: 4, type: 'vec4' },
        { name: 'origin', size: 3, type: 'vec3' },
        { name: 'worldReach', size: 1, type: 'float' },
        { name: 'detailOn', size: 1, type: 'float' },
      ],
      fragment: `#ifdef PHOTO_GROUND
uniform vec4 square0;
uniform vec4 square1;
uniform vec4 square2;
uniform vec4 sharpSquare0;
uniform vec4 sharpSquare1;
uniform vec3 grass;
uniform vec4 sea;
uniform vec3 origin;
uniform float worldReach;
uniform float detailOn;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer, scene: Scene) {
    for (let i = 0; i < LAYERS; i++) {
      const layer = this.worldBase?.windows[i];
      if (layer) {
        const half = layer.ready && this.worldBase.active() ? layer.half : 0;
        this.squares[i].set(layer.x, layer.z, half, Math.max(1, half / 5));
      }
      ubo.updateVector4(`square${i}`, layer || this.textures[i].isReady() ? this.squares[i] : NO_PHOTO);
      ubo.setTexture(`photo${i}`, this.textures[i]);
    }
    for (let i = 0; i < 2; i++) {
      const sharp = this.worldBase?.sharp[i], half = sharp?.ready && this.worldBase!.active() ? sharp.half : 0;
      ubo.updateFloat4(`sharpSquare${i}`, sharp?.x ?? 0, sharp?.z ?? 0, half, Math.max(1, half / 5));
      if (sharp) ubo.setTexture(`sharpPhoto${i}`, sharp.texture);
    }
    ubo.updateColor3('grass', this.grass);
    ubo.updateVector4('sea', this.sea);
    ubo.updateVector3('origin', scene.floatingOriginOffset);
    ubo.updateFloat('detailOn', this.detail.isReady() ? 1 : 0);
    ubo.setTexture('groundDetail', this.detail);
    if (this.worldBase) {
      ubo.setTexture('worldBase', this.worldBase.texture);
      ubo.updateFloat('worldReach', this.worldBase.active() ? this.worldBase.reach : 0);
    } else {
      ubo.updateFloat('worldReach', 0);
    }
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return skirtsPlain('PHOTO_GROUND');
    return {
      ...HAZE_FROM_EYE,
      CUSTOM_FRAGMENT_DEFINITIONS: definitions,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
#ifdef PHOTO_GROUND
  // Shader positions are relative to the floating origin (scene.ts); the photos are placed
  // in the map's own.
  diffuseColor = groundColour(vPositionW + origin, vPositionW, normalW, vEyePosition.xyz + origin);
#endif`,
    };
  }
}

/** ms until a photo is asked for again whose server did not answer. One it does not have is not. */
export const AGAIN = 15_000;
/** In place of a photo that is not in: nothing of it shows, but what lies under it. */
const NO_PHOTO = new Vector4(0, 0, 0, 1);

const photos = new WeakMap<Scene, Map<string, Texture>>();
/** The maps' own photos by file, as last taken in: one whose texture is gone is no longer in. */
function photosIn(scene: Scene): Map<string, Texture> {
  const known = photos.get(scene) ?? new Map<string, Texture>();
  photos.set(scene, known);
  return known;
}
/** The same photo once more, each to be disposed of: the map built again with other detail has it at once, its ground not black meanwhile. */
function sharedPhoto(scene: Scene, of?: Texture): Texture | undefined {
  const internal = of?._texture;
  if (!internal) return undefined;
  const same = new Texture(null, scene);
  internal.incrementReferences();
  same._texture = internal;
  same.wrapU = of.wrapU;
  same.wrapV = of.wrapV;
  same.anisotropicFilteringLevel = 8; // as photoTexture's, not the other's: Ultra's 16 would stay on High
  return same;
}

/**
 * The material for a map's images, widest first. grass: the colour beyond the photos;
 * seaLevel: the sea's height in the map's frame (ground within 5 cm of it is sea);
 * walls: the close-up pattern is laid along steep ground, not stretched down it. Its colour is the photo's own,
 * lightened where the tiles are made (geodata photoWalls.ts).
 */
export function groundMaterial(
  scene: Scene,
  images: readonly GroundImage[],
  grass: Color3,
  seaLevel: number,
  water: WorldWater,
  walls: boolean,
  worldBase?: WorldBaseTexture,
) {
  const material = new StandardMaterial('ground', scene);
  material.diffuseColor = Color3.White(); // the plugin gives the colour
  material.specularColor = Color3.Black();
  // Push local ground behind buildings (0), runways (+12), taxiways (+18/+24), and aprons (+30),
  // while staying ahead of world terrain (+42), so neither ground nor aprons bleed through walls.
  setBack(material, 2.5, 36);
  const known = photosIn(scene), loaded = images.map(({ file }) => sharedPhoto(scene, known.get(file)) ?? new Texture(null, scene)); // empty until each photo is in
  const textures: Texture[] = [], squares: Vector4[] = [];
  for (let i = 0; i < LAYERS; i++) {
    if (images.length) {
      const n = Math.min(i, images.length - 1);
      const { half, centre: [x, z] = [0, 0] } = images[n];
      // The widest photo fades into the base over 400 m; the sharper ones over 10%.
      const fade = n === 0 ? Math.min(400, half / 4) : half / 10;
      textures.push(loaded[n]);
      squares.push(new Vector4(x, z, half, fade));
    } else if (worldBase) {
      textures.push(worldBase.windows[i]?.texture ?? worldBase.texture);
      squares.push(new Vector4(0, 0, 0, 1));
    }
  }
  water.shade(material, true);
  new PhotoGround(
    material,
    textures,
    squares,
    grass,
    new Vector4(SEA.r, SEA.g, SEA.b, Math.max(-1e9, seaLevel)),
    detailTexture(scene),
    walls,
    worldBase,
  );
  material.freeze(); // its own settings never change, and the plugins' are bound all the same, once a frame and camera
  let gone = false;
  const keep = (i: number) => {
    known.set(images[i].file, loaded[i]);
    packPhoto(scene, loaded[i]);
  };
  const waits: ReturnType<typeof setTimeout>[] = [];
  /**
   * Takes in the photo i, now and again once the graphics were lost and came back: nothing keeps it beside the graphics card.
   * late: it did not come before. Nothing waits for it then, and it was said.
   */
  const take = async (i: number, late: boolean) => {
    const wait = {}, { file } = images[i];
    if (!late) scene.addPendingData(wait); // the loading screen stays until it is in
    clearTimeout(waits[i]);
    let silent = true;
    try {
      const res = await placeFetch(file);
      silent = res.status >= 500;
      if (!res.ok) throw new Error(`${res.status} ${file}`);
      const image = await readPhoto(await res.blob());
      if (gone || scene.isDisposed) return image.close();
      const before = loaded[i], photo = photoTexture(scene, image);
      loaded[i] = photo;
      textures.forEach((t, n) => { if (t === before) textures[n] = photo; });
      before.dispose();
      keep(i);
    } catch (err) {
      if (gone || scene.isDisposed) return;
      if (!late) reportMissing(`photo ${file}`, err);
      if (silent) waits[i] = setTimeout(ask, AGAIN, i, true);
    } finally {
      scene.removePendingData(wait);
    }
  };
  function ask(i: number, late = false) { take(i, late).catch(reportAsyncError); }
  for (const [i, photo] of loaded.entries()) if (photo._texture) keep(i); else ask(i);
  const again = scene.getEngine().onContextRestoredObservable.add(() => images.forEach((_, i) => ask(i)));
  material.onDisposeObservable.add(() => {
    gone = true;
    for (const wait of waits) clearTimeout(wait);
    scene.getEngine().onContextRestoredObservable.remove(again);
    for (const t of loaded) t.dispose();
  });
  return material;
}
