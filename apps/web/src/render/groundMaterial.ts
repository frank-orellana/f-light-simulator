// The ground's look on maps with aerial photos (FieldMap.imagery): each photo covers a square,
// the sharper ones drawn over the wider; beyond them, plain grass. Close to the camera the
// ground's own detail is added (groundDetail.ts), finer than any photo: the eye judges height by it. One material for the
// whole ground (and runway tops), picked by world position, so it is one draw call and the
// photos line up across meshes. Ground at sea level is sea, as on the world's terrain
// (worldTerrain.ts). A standard material whose colour comes from a plugin, so the
// scene's sun, sky and shadows light it like everything else.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { GroundImage, WaterGrid } from '@f-light/core/map';
import { HAZE_FROM_EYE } from './haze';
import { DETAIL_SHADER, detailTexture } from './groundDetail';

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
#ifdef WATER_MASK
uniform sampler2D waterTex;
#endif

${DETAIL_SHADER}
float coverage(vec4 s, vec2 at) {
  vec2 d = s.z - abs(at - s.xy);
  return clamp(min(d.x, d.y) / s.w, 0.0, 1.0);
}

vec3 photoLayer(vec3 under, sampler2D image, vec4 s, vec2 at, float shown) {
  if (shown <= 0.0) return under;
  vec4 pixel = texture2D(image, (at - s.xy + s.z) / (2.0 * s.z));
#ifdef TILE_WINDOWS
  shown *= pixel.a;
#endif
  return mix(under, pixel.rgb, shown);
}

#ifdef SHARP_WINDOW
vec3 windowLayer(vec3 under, sampler2D image, vec4 s, vec2 at) {
  float shown = coverage(s, at);
  if (shown <= 0.0) return under;
  vec4 pixel = texture2D(image, (at - s.xy + s.z) / (2.0 * s.z));
  return mix(under, pixel.rgb, pixel.a * shown);
}
#endif

// Value noise, 0..1.
float groundHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float groundNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), u.x),
    mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + 1.0), u.x), u.y);
}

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

float waterMask(vec3 world) {
#ifdef WATER_MASK
  if (waterReach > 0.0) {
    vec2 uv = (world.xz + waterReach) / (2.0 * waterReach);
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
      return texture2D(waterTex, uv).r;
    }
  }
#endif
  // Outside the water mask: only ground right at sea level (matching groundBase's 0.05 m sea threshold).
  return 1.0 - smoothstep(0.02, 0.05, abs(world.y - sea.w));
}

vec3 shadeWater(vec3 base, vec3 world, vec3 eye, float wet) {
  float dist = distance(eye, world);
  // Subtle animated two-octave ripples, faded out in the distance to avoid shimmer.
  float detail = 1.0 - smoothstep(250.0, 1600.0, dist);
  vec2 p1 = world.xz * 0.13 + vec2(waterTime * 0.28, waterTime * 0.17);
  vec2 p2 = world.xz * 0.37 + vec2(-waterTime * 0.42, waterTime * 0.31);
  float n0 = groundNoise(p1) * 0.65 + groundNoise(p2) * 0.35;
  float nx = groundNoise(p1 + vec2(0.18, 0.0)) * 0.65 + groundNoise(p2 + vec2(0.18, 0.0)) * 0.35;
  float nz = groundNoise(p1 + vec2(0.0, 0.18)) * 0.65 + groundNoise(p2 + vec2(0.0, 0.18)) * 0.35;
  float amp = 0.32 * detail;
  vec3 N = normalize(vec3((n0 - nx) * amp, 1.0, (n0 - nz) * amp));
  vec3 V = normalize(eye - world);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  // Fresnel sky reflection: grazing angles mirror the sky, looking straight down shows shoals/photo.
  float fresnel = pow(1.0 - ndv, 4.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(vec3(0.42, 0.66, 0.88), vec3(0.76, 0.87, 0.96), clamp(1.0 - max(R.y, 0.0) * 1.4, 0.0, 1.0));
  vec3 deep = mix(base * vec3(0.72, 0.86, 0.96), sea.rgb * 0.85, 0.28);
  vec3 col = mix(deep, sky, mix(0.14, 0.76, fresnel));
  // Sun specular glint on the ripples.
  vec3 L = normalize(waterSun);
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float glint = (pow(ndh, 96.0) * 0.85 + pow(ndh, 18.0) * 0.12) * max(L.y, 0.0);
  col += vec3(1.0, 0.96, 0.88) * glint;
  return mix(base, col, wet);
}

vec3 groundColour(vec3 world, vec3 eye) {
#ifdef TILE_WINDOWS
  // Some windows extend past the available tiles. Alpha reveals the coarser ground there.
  vec3 colour = groundBase(world);
  colour = photoLayer(colour, photo0, square0, world.xz, coverage(square0, world.xz));
  colour = photoLayer(colour, photo1, square1, world.xz, coverage(square1, world.xz));
  colour = photoLayer(colour, photo2, square2, world.xz, coverage(square2, world.xz));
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
  vec3 face = cross(dFdx(world), dFdy(world));
  float level = step(0.2 * length(face), abs(face.y));
  colour = detailedPhoto(colour, world.xz, (1.0 - wet) * level);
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
  private readonly sun: Vector3;
  private readonly detail: Texture;
  private readonly worldBase?: WorldBaseTexture;
  private readonly waterTex?: RawTexture;
  private readonly waterReach: number;

  constructor(
    material: StandardMaterial, textures: Texture[], squares: Vector4[], grass: Color3, sea: Vector4, sun: Vector3, detail: Texture,
    worldBase?: WorldBaseTexture, waterTex?: RawTexture, waterReach = 0,
  ) {
    super(material, 'PhotoGround', 200, { PHOTO_GROUND: false, WORLD_BASE: false, SHARP_WINDOW: false, TILE_WINDOWS: false, WATER_MASK: false });
    this.textures = textures;
    this.squares = squares;
    this.grass = grass;
    this.sea = sea;
    this.sun = sun;
    this.detail = detail;
    this.worldBase = worldBase;
    this.waterTex = waterTex;
    this.waterReach = waterReach;
    this._enable(true);
  }

  override getClassName() { return 'PhotoGround'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.PHOTO_GROUND = true;
    defines.SPECULARTERM = false; // the lights would have every pixel work out a shine that is black
    defines.TILE_WINDOWS = !!this.worldBase?.windows.length;
    defines.WORLD_BASE = !!this.worldBase;
    defines.SHARP_WINDOW = !!this.worldBase?.sharp.length;
    defines.WATER_MASK = !!this.waterTex;
  }
  override getSamplers(samplers: string[]) {
    samplers.push('photo0', 'photo1', 'photo2', 'groundDetail');
    if (this.worldBase) samplers.push('worldBase');
    if (this.worldBase?.sharp.length) samplers.push('sharpPhoto0', 'sharpPhoto1');
    if (this.waterTex) samplers.push('waterTex');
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
        { name: 'waterSun', size: 3, type: 'vec3' },
        { name: 'waterReach', size: 1, type: 'float' },
        { name: 'waterTime', size: 1, type: 'float' },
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
uniform vec3 waterSun;
uniform float waterReach;
uniform float waterTime;
uniform float detailOn;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer, scene: Scene) {
    for (let i = 0; i < LAYERS; i++) {
      const layer = this.worldBase?.windows[i];
      if (layer) {
        const half = layer.ready && this.worldBase!.active() ? layer.half : 0;
        this.squares[i].set(layer.x, layer.z, half, Math.max(1, half / 5));
      }
      ubo.updateVector4(`square${i}`, this.squares[i]);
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
    ubo.updateVector3('waterSun', this.sun);
    ubo.updateFloat('waterReach', this.waterReach);
    ubo.updateFloat('waterTime', (performance.now() * 0.001) % 3600);
    ubo.updateFloat('detailOn', this.detail.isReady() ? 1 : 0);
    ubo.setTexture('groundDetail', this.detail);
    if (this.waterTex) ubo.setTexture('waterTex', this.waterTex);
    if (this.worldBase) {
      ubo.setTexture('worldBase', this.worldBase.texture);
      ubo.updateFloat('worldReach', this.worldBase.active() ? this.worldBase.reach : 0);
    } else {
      ubo.updateFloat('worldReach', 0);
    }
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
      ...HAZE_FROM_EYE,
      CUSTOM_FRAGMENT_DEFINITIONS: definitions,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
#ifdef PHOTO_GROUND
  // Shader positions are relative to the floating origin (scene.ts); the photos are placed
  // in the map's own.
  diffuseColor = groundColour(vPositionW + origin, vEyePosition.xyz + origin);
#endif`,
    };
  }
}

/** Builds a compact, softly feathered 1-byte luminance mask texture (<= 512×512, ~256 KB) from WaterGrid. */
function waterMaskTexture(scene: Scene, grid: WaterGrid): RawTexture {
  const srcN = grid.rows.length;
  const size = Math.min(srcN, 512);
  const scale = srcN / size;
  const raw = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const row = grid.rows[Math.min(srcN - 1, Math.floor((y + 0.5) * scale))];
    const base = y * size;
    for (let r = 0; r + 1 < row.length; r += 2) {
      const x0 = Math.max(0, Math.floor(row[r] / scale));
      const x1 = Math.min(size, Math.ceil(row[r + 1] / scale));
      for (let x = x0; x < x1; x++) raw[base + x] = 255;
    }
  }
  // One-pass separable 3-tap blur to soften 5–10 m grid edges along shorelines.
  const tmp = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const b = y * size;
    for (let x = 0; x < size; x++) {
      tmp[b + x] = (raw[b + Math.max(0, x - 1)] + raw[b + x] * 2 + raw[b + Math.min(size - 1, x + 1)]) >> 2;
    }
  }
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const y0 = Math.max(0, y - 1) * size, y1 = y * size, y2 = Math.min(size - 1, y + 1) * size;
    for (let x = 0; x < size; x++) {
      out[y1 + x] = (tmp[y0 + x] + tmp[y1 + x] * 2 + tmp[y2 + x]) >> 2;
    }
  }
  const tex = RawTexture.CreateLuminanceTexture(out, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.name = 'waterMask';
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

/**
 * The material for a map's images, widest first. grass: the colour beyond the photos;
 * seaLevel: the sea's height in the map's frame (ground within 5 cm of it is sea).
 */
export function groundMaterial(
  scene: Scene,
  images: readonly GroundImage[],
  grass: Color3,
  seaLevel = -Infinity,
  worldBase?: WorldBaseTexture,
  water?: WaterGrid,
  sunDir: readonly [number, number, number] = [0.25, 0.85, 0.45],
) {
  const material = new StandardMaterial('ground', scene);
  material.diffuseColor = Color3.White(); // the plugin gives the colour
  material.specularColor = Color3.Black();
  // Push local ground behind buildings (0), runways (+2..+12), taxiways (+18/+24), and aprons (+30),
  // while staying ahead of world terrain (+42), so neither ground nor aprons bleed through walls.
  material.zOffset = 2.5;
  material.zOffsetUnits = 36;
  const loaded = images.map((image) => {
    const t = new Texture(image.file, scene);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 8; // sharp when looked at low across the ground
    return t;
  });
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
  const waterTex = water?.rows.length ? waterMaskTexture(scene, water) : undefined;
  new PhotoGround(
    material,
    textures,
    squares,
    grass,
    new Vector4(SEA.r, SEA.g, SEA.b, Math.max(-1e9, seaLevel)),
    new Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize(),
    detailTexture(scene),
    worldBase,
    waterTex,
    water?.reach ?? 0,
  );
  material.onDisposeObservable.add(() => {
    for (const t of loaded) t.dispose();
    waterTex?.dispose();
  });
  return material;
}
