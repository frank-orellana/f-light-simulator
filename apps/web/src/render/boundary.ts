// The flying area's edge (FieldMap.perimeter), drawn as a wall of haze: what lies beyond it
// is washed out, like distance, and where the aircraft comes near it a grid lights up, a
// barrier it is about to cross. Four see-through quads and one shader: cheap on phones, no
// post-processing pass.
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Area } from '@f-light/core/map';

/** The wall's height, m: it fades out towards the top. */
const HEIGHT = 800;
/** Within this distance of the aircraft the grid shows, brightest close by (m). */
const NEAR = 250;

const vertex = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
#ifdef MULTIVIEW
uniform mat4 viewProjectionR;
#endif
varying vec3 vWorld;
varying vec2 vSide;
void main() {
  vSide = position.xz;
  vec4 p = world * vec4(position, 1.0);
  vWorld = p.xyz;
#ifdef MULTIVIEW
  gl_Position = gl_ViewID_OVR == 0u ? viewProjection * p : viewProjectionR * p; // both eyes at once
#else
  gl_Position = viewProjection * p;
#endif
}`;

const fragment = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec2 vSide;
uniform vec3 eye;
uniform vec3 origin;
uniform vec3 aircraft;
uniform vec3 haze;
uniform float height;
uniform float near;
uniform vec2 fogRange;

// 1 on a grid line every 'every' metres, as wide as about a pixel at this distance.
float grid(vec2 p, float every, float width) {
  vec2 d = abs(fract(p / every + 0.5) - 0.5) * every;
  return 1.0 - smoothstep(0.0, width, min(d.x, d.y));
}

void main() {
  // On the map: vWorld is from the floating origin, which is where the camera is (scene.ts).
  vec3 place = vWorld + origin;
  float fade = 1.0 - smoothstep(height * 0.4, height, place.y);
  // The wall's own horizontal measure: whichever of x and z runs along it.
  vec2 along = vec2(abs(vSide.x) > abs(vSide.y) ? place.z : place.x, place.y);
  // Long sides of the perimeter can cross the far clip plane. Fade them into the
  // same fog as the ground before they are clipped, leaving the nearby grid intact.
  float range = distance(eye, vWorld);
  fade *= 1.0 - smoothstep(fogRange.x, fogRange.y, range);
  float width = 0.15 + range * 0.0015;
  float close = 1.0 - smoothstep(near * 0.15, near, distance(aircraft, vWorld));
  float lines = grid(along, 10.0, width) * close;
  float alpha = (0.32 + 0.25 * close + 0.55 * lines) * fade;
  vec3 colour = mix(haze, vec3(1.0, 0.55, 0.35), lines * 0.8);
  gl_FragColor = vec4(colour, alpha);
}`;

export interface Boundary {
  /** Each frame: the active flying area, and where the aircraft is. */
  update(area: Area, aircraft: Vector3): void;
  dispose(): void;
}

/** haze: the colour things fade to beyond the edge (the sky's, near the horizon). */
export function createBoundary(scene: Scene, haze: Vector3): Boundary {
  // A unit square's four sides, x and z -1..1, y 0..1 (from just under the ground).
  const positions: number[] = [], indices: number[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  corners.forEach(([x0, z0], i) => {
    const [x1, z1] = corners[(i + 1) % 4], n = positions.length / 3;
    positions.push(x0, -0.01, z0, x1, -0.01, z1, x1, 1, z1, x0, 1, z0);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  const wall = new Mesh('boundary', scene);
  data.applyToMesh(wall);

  const material = new ShaderMaterial('boundary', scene, { vertexSource: vertex, fragmentSource: fragment }, {
    attributes: ['position'],
    uniforms: ['world', 'viewProjection', 'viewProjectionR', 'eye', 'origin', 'aircraft', 'haze', 'height', 'near', 'fogRange'],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false; // seen from inside and out
  material.disableDepthWrite = true; // what is behind it still draws
  // Twice the depth bias of roofs and windows (field.ts, inFront), so the haze covers them
  // too when they stand just behind the wall; it writes no depth, so it hides nothing else.
  material.zOffset = -2;
  material.zOffsetUnits = -8;
  material.alphaMode = Constants.ALPHA_COMBINE;
  material.setVector3('haze', haze);
  material.setFloat('height', HEIGHT);
  material.setFloat('near', NEAR);
  material.setVector2('fogRange', new Vector2(scene.fogStart, scene.fogEnd));
  const aircraft = new Vector3(), relative = new Vector3();
  // Positions in the shader are relative to the floating origin (scene.ts): these too.
  material.onBindObservable.add(() => {
    const effect = material.getEffect();
    const camera = scene.activeCamera, origin = scene.floatingOriginOffset;
    if (camera) effect?.setVector3('eye', camera.globalPosition.subtractToRef(origin, relative));
    effect?.setVector3('origin', origin);
    effect?.setVector3('aircraft', aircraft.subtractToRef(origin, relative));
  });
  wall.material = material;
  wall.isPickable = false;
  wall.alwaysSelectAsActiveMesh = true; // it surrounds the camera: never culled

  return {
    update({ x0, x1, z0, z1 }, at) {
      wall.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
      wall.scaling.set((x1 - x0) / 2, HEIGHT, (z1 - z0) / 2);
      aircraft.copyFrom(at);
    },
    dispose() {
      wall.dispose();
      material.dispose();
    },
  };
}
