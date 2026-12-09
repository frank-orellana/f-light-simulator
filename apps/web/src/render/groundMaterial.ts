// The ground's look on maps with aerial photos (FieldMap.imagery): each photo covers a square,
// the sharper ones drawn over the wider; beyond them, plain grass. Close to the camera a fine
// grain is added, finer than any photo: the eye judges height by it. One material for the
// whole ground (and runway tops), picked by world position, so it is one draw call and the
// photos line up across meshes.
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { GroundImage } from '@f-light/core/map';

/** Photos drawn at most; a map with fewer repeats its last. */
const LAYERS = 3;

const vertex = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec3 vNormal;
// Paving is drawn as instances of one box (field.ts): each has its own matrix. Without it,
// every instance would be the unit box at the origin.
#ifdef INSTANCES
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
#endif
void main() {
#ifdef INSTANCES
  mat4 finalWorld = world * mat4(world0, world1, world2, world3);
#else
  mat4 finalWorld = world;
#endif
  vec4 p = finalWorld * vec4(position, 1.0);
  vWorld = p.xyz;
  vNormal = normalize(mat3(finalWorld) * normal);
  gl_Position = viewProjection * p;
}`;

const fragment = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormal;
uniform sampler2D photo0;
uniform sampler2D photo1;
uniform sampler2D photo2;
// Each photo's square: centre x, centre z, half side, fade (metres inside its edge where it
// is fully shown).
uniform vec4 square0;
uniform vec4 square1;
uniform vec4 square2;
uniform vec3 grass;
uniform vec3 sun;
uniform vec3 eye;

vec3 layer(vec3 under, sampler2D image, vec4 s) {
  vec2 local = vWorld.xz - s.xy;
  vec2 d = s.z - abs(local);
  float shown = clamp(min(d.x, d.y) / s.w, 0.0, 1.0);
  if (shown <= 0.0) return under;
  return mix(under, texture2D(image, (local + s.z) / (2.0 * s.z)).rgb, shown);
}

// Value noise, 0..1.
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x), u.y);
}

void main() {
  vec3 colour = layer(grass, photo0, square0);
  colour = layer(colour, photo1, square1);
  colour = layer(colour, photo2, square2);
  // Grain at 0.3 m and 1.5 m, gone by 120 m away (where it would only shimmer).
  float near = 1.0 - smoothstep(30.0, 120.0, distance(eye, vWorld));
  if (near > 0.0) {
    float grain = noise(vWorld.xz * 3.3) * 0.6 + noise(vWorld.xz * 0.7) * 0.4;
    colour *= 1.0 + (grain - 0.5) * 0.35 * near;
  }
  // Like the scene's hemispheric light on the other materials.
  float light = 0.5 + 0.5 * dot(normalize(vNormal), sun);
  gl_FragColor = vec4(colour * light, 1.0);
}`;

/**
 * The material for a map's images, widest first. grass: the colour beyond the photos; sun:
 * the scene light's direction.
 */
export function groundMaterial(scene: Scene, images: readonly GroundImage[], grass: Color3, sun: Vector3) {
  const material = new ShaderMaterial('ground', scene, { vertexSource: vertex, fragmentSource: fragment }, {
    attributes: ['position', 'normal'],
    uniforms: ['world', 'viewProjection', 'grass', 'sun', 'eye', 'square0', 'square1', 'square2'],
    samplers: ['photo0', 'photo1', 'photo2'],
  });
  const textures = images.map((image) => {
    const t = new Texture(image.file, scene);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 8; // sharp when looked at low across the ground
    return t;
  });
  for (let i = 0; i < LAYERS; i++) {
    const n = Math.min(i, images.length - 1);
    const { half, centre: [x, z] = [0, 0] } = images[n];
    // The widest photo fades into the grass over 400 m; the sharper ones into it over 10%.
    const fade = n === 0 ? Math.min(400, half / 4) : half / 10;
    material.setTexture(`photo${i}`, textures[n]);
    material.setVector4(`square${i}`, new Vector4(x, z, half, fade));
  }
  material.setColor3('grass', grass);
  material.setVector3('sun', sun.normalizeToNew());
  material.onBindObservable.add(() => {
    const camera = scene.activeCamera;
    if (camera) material.getEffect()?.setVector3('eye', camera.globalPosition);
  });
  return material;
}
