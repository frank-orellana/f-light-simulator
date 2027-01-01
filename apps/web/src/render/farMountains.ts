// The mountains beyond the drawn ground, on High and Ultra (docs/TERRAIN.md, "Distant mountains"): one mesh
// with one photo, which a place has only where there are any to see (geodata, place/farMountains.ts).
// They stand where the ground has faded into the haze, in the depth buffer too: what is nearer hides them,
// they hide the ground beyond, and the cameras' far end stays where it is. Among themselves they
// are drawn from far to near. They fade into the sky's colour with the distance, and from
// the skyline down to where nearer ground, faded already, would cut its shape out of them: over the skyline's whole
// height, so that no lower edge is seen, and altogether where only small tops or a thin strip would be left.
import { Constants } from '@babylonjs/core/Engines/constants';
import { Material } from '@babylonjs/core/Materials/material';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { decodeMountains, fogSlope, MOUNTAIN_EYE, mountainMesh, mountainRidges, ridgeSlopes, skylineClear, TAPER, tapered, type FarMountains } from '@f-light/core/farMountains';
import type { FieldMap } from '@f-light/core/map';
import { reportMissing } from '../platform/errors';
import { placeFetch } from '../platform/placeFiles';
import { drawnLate } from './batch';

/** How many bearings round the eye the faded ground's height is known at, and how many are looked at each frame. */
const BEARINGS = 256, A_FRAME = 8;
/** The skyline's height is evened out over so many bearings to each side: a wide ridge keeps its height, a small top alone has hardly any. */
const EVEN = 3;
/** Looked at in a row, so many leave every bearing with what is beside it known. */
const ALL = BEARINGS + 2 * (EVEN + TAPER);
/** From high up no faded ground tells where the fade begins: this far under the eye's level then, rise over distance. */
const LOWEST = -0.05;
/**
 * And they fade by their height over the field, whatever the eye's, up to this rise over distance: from high up it
 * looks over their low country, which the file leaves out.
 */
const HIGH = 0.03;
/** The air's own light on what is darker than it: so much of the difference is left. */
const DARK = 0.6;
/** They are clear at this part of the skyline's height. */
const WHOLE = 0.9;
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
varying vec3 vAir;
varying float vUp;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vAway = p.xyz - eye;
  vUv = uv;
  vSides = uv2;
  float level = length(vAway.xz);
  // How clear the air leaves it, how much of its colour, and how it comes out of the ground's haze, and begins round the field where the file does.
  vAir = vec3(exp(-level / 90000.0), exp(-level / 20000.0), smoothstep(11500.0, 18000.0, level) * smoothstep(12000.0, 16000.0, length(position.xz)));
  vUp = (position.y - ${MOUNTAIN_EYE.toFixed(1)}) / length(position.xz) * ${(1 / HIGH).toFixed(3)};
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
varying vec3 vAir;
varying float vUp;
uniform sampler2D photo;
uniform vec3 haze;
uniform vec4 fade[${BEARINGS / 2}]; // two bearings each: the slope it begins at, and how fast it goes
vec2 fadeAt(int i) {
  i = i & ${BEARINGS - 1};
  vec4 two = fade[i >> 1];
  return (i & 1) == 0 ? two.xy : two.zw;
}
void main() {
  float at = atan(vAway.x, vAway.z) * ${(BEARINGS / 2 / Math.PI).toFixed(6)} + ${BEARINGS.toFixed(1)};
  int i = int(at);
  vec2 from = mix(fadeAt(i), fadeAt(i + 1), fract(at));
  float there = vAir.z * smoothstep(0.0, 5.0, min(vSides.x, vSides.y))
    * smoothstep(0.0, 1.0, min(vUp, (vAway.y / length(vAway.xz) - from.x) * from.y));
  const vec3 light = vec3(0.3, 0.6, 0.1);
  vec3 lit = texture2D(photo, vUv).rgb;
  vec3 over = mix(vec3(dot(lit, light)), lit, vAir.y) - haze;
  over *= vAir.x * mix(${DARK.toFixed(2)}, 1.0, smoothstep(-0.1, 0.1, dot(over, light)));
  // Seen through where it is faded: else a near ridge, faded, cuts its shape out of a clearer one behind.
  gl_FragColor = vec4(haze + over, there);
}`;

/** The mean of what is there (over -1) at the bearings to each side. */
function evened(at: (n: number) => number): number {
  let sum = 0, count = 0;
  for (let n = -EVEN; n <= EVEN; n++) {
    if (at(n) <= -1) continue;
    sum += at(n);
    count++;
  }
  return count ? sum / count : -1;
}

export function createFarMountains(scene: Scene) {
  let mesh: Mesh | undefined, mountains: FarMountains | undefined, ridges: Float32Array | undefined, map: FieldMap | undefined, file: string | undefined, photo: Texture | undefined, next = 0;
  /** Which load is the last: one overtaken by another, of the same file too, comes to nothing. */
  let loads = 0;
  /** So many bearings are to be looked at anew, not eased: after a jump, and at first. */
  let anew = 0;
  /** How steeply the eye looks up at the faded ground, by bearing, and at the skyline; and the skyline's rise over the field, and how clear that leaves them. */
  const slopes = new Float32Array(BEARINGS), tops = new Float32Array(BEARINGS), rises = new Float32Array(BEARINGS), clear = new Float32Array(BEARINGS);
  /** For the shader: the slope the fade begins at, and one over how much of it there is, by bearing. */
  const fade = new Array<number>(BEARINGS * 2).fill(0);

  const material = new ShaderMaterial('farMountains', scene, { vertexSource: vertex, fragmentSource: fragment }, {
    attributes: ['position', 'uv', 'uv2'],
    uniforms: ['world', 'viewProjection', 'viewProjectionR', 'eye', 'depth', 'haze', 'fade'],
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
    effect.setArray4('fade', fade);
    scene.getEngine().setAlphaMode(Constants.ALPHA_COMBINE); // here: Babylon would draw what it calls see-through after the water
  });

  // Made once, not each frame: garbage makes a phone stutter.
  const eyeAt: [number, number, number] = [0, 0, 0], seen: [number, number] = [0, 0];
  const groundAt = (x: number, z: number) => map?.world?.heightAt(x, z);
  const around = (b: number) => (b + BEARINGS) % BEARINGS;

  const footAt = (b: number) => Math.max(LOWEST, slopes[around(b - 1)], slopes[b], slopes[around(b + 1)]);
  const riseAt = (b: number) => evened((n) => tops[around(b + n)]) - footAt(b);
  /** What the shader is told of a bearing, once those beside it are known. */
  function setFade(b: number) {
    const rise = riseAt(b);
    fade[b * 2] = footAt(b);
    fade[b * 2 + 1] = rise > 0 ? tapered(clear, b) / (rise * WHOLE) : 0;
  }

  function drop() {
    loads++;
    mesh?.dispose();
    photo?.dispose();
    mesh = photo = mountains = ridges = file = undefined;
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
    drawnLate(mesh, true); // they write no depth: ground drawn after them, faded to the sky's colour, would cut its shape out of them
    mesh.onAfterRenderObservable.add(() => scene.getEngine().setAlphaMode(Constants.ALPHA_DISABLE));
    mountains = decoded;
    ridges = mountainRidges({ positions });
    fade.fill(0);
    anew = ALL;
  }

  return {
    setMap(to: FieldMap, shown: boolean) {
      map = to;
      const from = shown ? to.mountains : undefined;
      if (from?.file === file) return;
      drop();
      if (!from) return;
      file = from.file;
      const turn = loads;
      load(from, turn).catch((error: unknown) => {
        if (turn !== loads) return;
        drop();
        reportMissing(`mountains ${from.file}`, error);
      });
    },
    /** Each frame: where the eye is. The faded ground is looked at a few bearings at a time. */
    update(eye: Vector3) {
      if (!mountains || !ridges || !map?.world) return;
      if (Vector3.DistanceSquared(eye, before) > 300 ** 2) anew = ALL; // a jump
      before.copyFrom(eye);
      eye.toArray(eyeAt);
      for (let i = anew || A_FRAME; i > 0; i--) { // after a jump all round at once
        const b = next = (next + 1) % BEARINGS, bearing = b / BEARINGS * 2 * Math.PI, known = around(b - EVEN);
        ridgeSlopes(ridges, eye.x, eye.z, bearing, eye.y, MOUNTAIN_EYE, seen);
        if (seen[0] > -1) { // wherever the eye is: the file's sectors are the field's
          const ease = anew || tops[b] === -1 ? 1 : 0.3; // no jumps in flight
          slopes[b] += (fogSlope(groundAt, eyeAt, bearing) - slopes[b]) * ease;
          tops[b] += (seen[0] - tops[b]) * ease;
          rises[b] += (seen[1] - rises[b]) * ease;
        } else slopes[b] = tops[b] = rises[b] = -1;
        const now = skylineClear(riseAt(known), evened((n) => rises[around(known + n)]));
        clear[known] += (now - clear[known]) * (anew ? 1 : 0.3);
        setFade(around(known - TAPER));
      }
      anew = 0;
    },
    dispose() {
      drop();
      material.dispose();
    },
  };
}
