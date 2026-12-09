// The ground's look on maps with aerial photos (FieldMap.imagery): each photo covers a square,
// the sharper ones drawn over the wider; beyond them, plain grass. Close to the camera a fine
// grain is added, finer than any photo: the eye judges height by it. One material for the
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

/** The ground's colours beyond the photos, here and on the world's terrain. */
export const GRASS = new Color3(0.25, 0.45, 0.2);
export const SEA = new Color3(0.17, 0.3, 0.42);
/** Ground at most this high above sea level is sea, m (the terrain tools clamp the sea to 0). */
export const SEA_LEVEL = 0.05;

/** Photos drawn at most; a map with fewer repeats its last. */
const LAYERS = 3;

const definitions = /* glsl */ `
#ifdef PHOTO_GROUND
uniform sampler2D photo0;
uniform sampler2D photo1;
uniform sampler2D photo2;

vec3 photoLayer(vec3 under, sampler2D image, vec4 s, vec2 at) {
  vec2 local = at - s.xy;
  vec2 d = s.z - abs(local);
  float shown = clamp(min(d.x, d.y) / s.w, 0.0, 1.0);
  if (shown <= 0.0) return under;
  return mix(under, texture2D(image, (local + s.z) / (2.0 * s.z)).rgb, shown);
}

// Value noise, 0..1.
float groundHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float groundNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), u.x),
    mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + 1.0), u.x), u.y);
}

vec3 groundColour(vec3 world, vec3 eye) {
  // Sea: at sea level, not below it (skirts hanging below the ground stay grass).
  vec3 colour = photoLayer(abs(world.y - sea.w) <= 0.05 ? sea.rgb : grass, photo0, square0, world.xz);
  colour = photoLayer(colour, photo1, square1, world.xz);
  colour = photoLayer(colour, photo2, square2, world.xz);
  // Grain at 0.3 m and 1.5 m, gone by 120 m away (where it would only shimmer).
  float near = 1.0 - smoothstep(30.0, 120.0, distance(eye, world));
  if (near > 0.0) {
    float grain = groundNoise(world.xz * 3.3) * 0.6 + groundNoise(world.xz * 0.7) * 0.4;
    colour *= 1.0 + (grain - 0.5) * 0.35 * near;
  }
  return colour;
}
#endif
`;

/** Puts the photos in place of the material's diffuse colour. */
class PhotoGround extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly textures: Texture[],
    // Each photo's square: centre x, centre z, half side, fade (metres inside its edge where
    // it is fully shown).
    private readonly squares: Vector4[],
    private readonly grass: Color3,
    // The sea's colour, and the sea's height in the map's frame (ground there is sea).
    private readonly sea: Vector4,
  ) {
    super(material, 'PhotoGround', 200, { PHOTO_GROUND: false });
    this._enable(true);
  }

  override getClassName() { return 'PhotoGround'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.PHOTO_GROUND = true; }
  override getSamplers(samplers: string[]) { samplers.push('photo0', 'photo1', 'photo2'); }
  override getUniforms() {
    return {
      ubo: [
        { name: 'square0', size: 4, type: 'vec4' },
        { name: 'square1', size: 4, type: 'vec4' },
        { name: 'square2', size: 4, type: 'vec4' },
        { name: 'grass', size: 3, type: 'vec3' },
        { name: 'sea', size: 4, type: 'vec4' },
        { name: 'origin', size: 3, type: 'vec3' },
      ],
      fragment: `#ifdef PHOTO_GROUND
uniform vec4 square0;
uniform vec4 square1;
uniform vec4 square2;
uniform vec3 grass;
uniform vec4 sea;
uniform vec3 origin;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer, scene: Scene) {
    for (let i = 0; i < LAYERS; i++) {
      ubo.updateVector4(`square${i}`, this.squares[i]);
      ubo.setTexture(`photo${i}`, this.textures[i]);
    }
    ubo.updateColor3('grass', this.grass);
    ubo.updateVector4('sea', this.sea);
    ubo.updateVector3('origin', scene.floatingOriginOffset);
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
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

/**
 * The material for a map's images, widest first. grass: the colour beyond the photos;
 * seaLevel: the sea's height in the map's frame (ground within 5 cm of it is sea).
 */
export function groundMaterial(scene: Scene, images: readonly GroundImage[], grass: Color3, seaLevel = -Infinity) {
  const material = new StandardMaterial('ground', scene);
  material.diffuseColor = Color3.White(); // the plugin gives the colour
  material.specularColor = Color3.Black();
  const loaded = images.map((image) => {
    const t = new Texture(image.file, scene);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 8; // sharp when looked at low across the ground
    return t;
  });
  const textures: Texture[] = [], squares: Vector4[] = [];
  for (let i = 0; i < LAYERS; i++) {
    const n = Math.min(i, images.length - 1);
    const { half, centre: [x, z] = [0, 0] } = images[n];
    // The widest photo fades into the grass over 400 m; the sharper ones into it over 10%.
    const fade = n === 0 ? Math.min(400, half / 4) : half / 10;
    textures.push(loaded[n]);
    squares.push(new Vector4(x, z, half, fade));
  }
  new PhotoGround(material, textures, squares, grass, new Vector4(SEA.r, SEA.g, SEA.b, Math.max(-1e9, seaLevel)));
  material.onDisposeObservable.add(() => { for (const t of loaded) t.dispose(); });
  return material;
}
