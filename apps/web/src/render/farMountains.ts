// The mountains beyond the drawn ground, on High and Ultra (docs/TERRAIN.md, "Distant mountains"): one mesh
// with one photo, which a place has only where there are any to see (geodata, place/farMountains.ts).
// They stand where the ground has faded into the haze, in the depth buffer too: what is nearer hides them,
// they hide the ground beyond, and the cameras' far end stays where it is. Among themselves they
// are drawn from far to near. They fade into the sky's colour with the distance, towards their foot, and
// down to where nearer ground, faded already, would cut its shape out of them.
import { Constants } from '@babylonjs/core/Engines/constants';
import { Material } from '@babylonjs/core/Materials/material';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { decodeMountains, fogSlope, inSectors, MOUNTAIN_EYE, mountainMesh, type FarMountains } from '@f-light/core/farMountains';
import type { FieldMap } from '@f-light/core/map';
import { reportMissing } from '../platform/errors';
import { placeFetch } from '../platform/placeFiles';
import { drawnLate } from './batch';

/** How many bearings round the eye the faded ground's height is known at, and how many are looked at each frame. */
const BEARINGS = 256, A_FRAME = 8;
/** They stand this part of the way to where the ground has faded wholly. */
const FRONT = 0.97;

const vertex = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec2 uv2;
uniform mat4 world;
uniform mat4 viewProjection;
#ifdef MULTIVIEW
uniform mat4 viewProjectionR;
#endif
uniform vec3 eye;
uniform vec2 depth; // from the camera's projection: what makes a depth of a distance
varying vec3 vAway;
varying vec2 vUv;
varying vec2 vSides;
varying float vFoot;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vAway = p.xyz - eye;
  vUv = uv;
  vSides = uv2;
  vFoot = (position.y - ${MOUNTAIN_EYE.toFixed(1)}) / length(position.xz);
#ifdef MULTIVIEW
  gl_Position = gl_ViewID_OVR == 0u ? viewProjection * p : viewProjectionR * p; // both eyes at once
#else
  gl_Position = viewProjection * p;
#endif
  // The depth of the point that is this way too, but as far as they stand.
  gl_Position.z = depth.x * gl_Position.w + depth.y * length(vAway);
}`;

const fragment = /* glsl */ `
precision highp float;
varying vec3 vAway;
varying vec2 vUv;
varying vec2 vSides;
varying float vFoot;
uniform sampler2D photo;
uniform vec3 haze;
uniform vec4 faded[${BEARINGS / 4}];
float fadedAt(int i) {
  i = i & ${BEARINGS - 1};
  return faded[i >> 2][i & 3];
}
void main() {
  float level = length(vAway.xz), at = atan(vAway.x, vAway.z) * ${(BEARINGS / 2 / Math.PI).toFixed(6)} + ${BEARINGS.toFixed(1)};
  int i = int(at);
  float ground = mix(fadedAt(i), fadedAt(i + 1), fract(at));
  // The last line: from high up, what lies well below the eye is haze too, with no faded ground there to tell.
  // Low ground is left in the haze, more of it the nearer it is: a low ridge's crest alone would float.
  float low = mix(0.06, 0.02, smoothstep(12000.0, 45000.0, level));
  float clear = exp(-level / 90000.0) * smoothstep(11500.0, 18000.0, level)
    * smoothstep(0.1, 1.0, vFoot / low) * smoothstep(0.0, 2.0, min(vSides.x, vSides.y))
    * smoothstep(0.001, 0.025, vAway.y / level - max(ground, -0.02));
  // Seen through where it is faded: else a near ridge, faded, cuts its shape out of a clearer one behind.
  gl_FragColor = vec4(mix(haze, texture2D(photo, vUv).rgb, clear), smoothstep(0.0, 0.25, clear));
}`;

export function createFarMountains(scene: Scene) {
  let mesh: Mesh | undefined, mountains: FarMountains | undefined, map: FieldMap | undefined, file: string | undefined, photo: Texture | undefined, next = 0;
  /** Which load is the last: one overtaken by another, of the same file too, comes to nothing. */
  let loads = 0;
  /** How steeply the eye looks up at the faded ground, by bearing; and the most of each and its two neighbours, for the shader. */
  const slopes = new Float32Array(BEARINGS), most = new Array<number>(BEARINGS);

  const material = new ShaderMaterial('farMountains', scene, { vertexSource: vertex, fragmentSource: fragment }, {
    attributes: ['position', 'uv', 'uv2'],
    uniforms: ['world', 'viewProjection', 'viewProjectionR', 'eye', 'depth', 'haze', 'faded'],
    samplers: ['photo'],
  });
  material.disableDepthWrite = true;
  material.sideOrientation = Material.ClockWiseSideOrientation; // as the file has them: else only their far sides are drawn, cut off below
  material.setColor3('haze', scene.fogColor);
  const relative = new Vector3(), before = new Vector3();
  material.onBindObservable.add(() => {
    const effect = material.getEffect(), camera = scene.activeCamera;
    if (!effect || !camera) return;
    effect.setVector3('eye', camera.globalPosition.subtractToRef(scene.floatingOriginOffset, relative));
    const p = scene.getProjectionMatrix().m; // not the camera's minZ: a headset's eyes have another there than they draw with
    effect.setFloat2('depth', p[10] / p[11], p[14] / (scene.fogEnd * FRONT));
    effect.setArray4('faded', most);
    scene.getEngine().setAlphaMode(Constants.ALPHA_COMBINE); // here: Babylon would draw what it calls see-through after the water
  });

  // Made once, not each frame: garbage makes a phone stutter.
  const eyeAt: [number, number, number] = [0, 0, 0];
  const groundAt = (x: number, z: number) => map?.world?.heightAt(x, z);
  const slopeAt = (b: number) => slopes[(b + BEARINGS) % BEARINGS];

  function clear() {
    loads++;
    mesh?.dispose();
    photo?.dispose();
    mesh = photo = mountains = file = undefined;
  }

  async function load(from: { file: string; photo: string }, turn: number) {
    const read = async (url: string) => {
      const res = await placeFetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return res;
    };
    const [shape, picture] = await Promise.all([read(from.file).then((r) => r.arrayBuffer()), read(from.photo).then((r) => r.blob())]);
    if (turn !== loads) return;
    const decoded = decodeMountains(shape), { positions, uvs, sides } = mountainMesh(decoded);
    const url = URL.createObjectURL(picture), done = () => URL.revokeObjectURL(url);
    photo = new Texture(url, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE, done, done);
    photo.wrapU = photo.wrapV = Texture.CLAMP_ADDRESSMODE;
    material.setTexture('photo', photo);
    const data = new VertexData();
    Object.assign(data, { positions, uvs, uvs2: sides, indices: decoded.triangles });
    mesh = new Mesh('farMountains', scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true; // most of the way round, and farther than the cameras' far end
    drawnLate(mesh);
    mesh.onAfterRenderObservable.add(() => scene.getEngine().setAlphaMode(Constants.ALPHA_DISABLE));
    mountains = decoded;
    slopes.fill(-1);
    most.fill(-1);
  }

  return {
    setMap(to: FieldMap, shown: boolean) {
      map = to;
      const from = shown ? to.mountains : undefined;
      if (from?.file === file) return;
      clear();
      if (!from) return;
      file = from.file;
      const turn = loads;
      load(from, turn).catch((error: unknown) => {
        if (turn !== loads) return;
        clear();
        reportMissing(`mountains ${from.file}`, error);
      });
    },
    /** Each frame: where the eye is. The faded ground is looked at a few bearings at a time. */
    update(eye: Vector3) {
      if (!mesh || !mountains || !map?.world) return;
      if (Vector3.DistanceSquared(eye, before) > 300 ** 2) slopes.fill(-1); // a jump: all of it anew, not eased
      before.copyFrom(eye);
      eye.toArray(eyeAt);
      for (let i = 0; i < A_FRAME; i++) {
        const b = next = (next + 1) % BEARINGS, step = 360 / BEARINGS;
        if (!inSectors(mountains.sectors, b * step, 5)) continue;
        const now = fogSlope(groundAt, eyeAt, b * step * Math.PI / 180);
        slopes[b] += (now - slopes[b]) * (slopes[b] === -1 ? 1 : 0.3); // no jumps in flight
        for (let n = b - 1; n <= b + 1; n++) {
          most[(n + BEARINGS) % BEARINGS] = Math.max(slopeAt(n - 1), slopeAt(n), slopeAt(n + 1));
        }
      }
    },
    dispose() {
      clear();
      material.dispose();
    },
  };
}
