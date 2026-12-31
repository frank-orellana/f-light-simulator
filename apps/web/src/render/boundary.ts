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
import { createWallExtent, FADE, hazeSeenFrom } from './wallExtent';

/** Within this distance of the aircraft the grid shows, brightest close by (m). */
const NEAR = 250;
/** The far haze ends softly under the origin's height, from the first to the second of these (m): what lies deep below, such as a canyon, keeps its colours. */
const VEIL_FULL = -20, VEIL_NONE = -270;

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
uniform float top;
uniform float near;
uniform float seen; // the far haze from this eye: hazeSeenFrom
uniform vec2 fogRange;

// 1 on a grid line every 'every' metres, as wide as about a pixel at this distance.
float grid(vec2 p, float every, float width) {
  vec2 d = abs(fract(p / every + 0.5) - 0.5) * every;
  return 1.0 - smoothstep(0.0, width, min(d.x, d.y));
}

void main() {
  // On the map: vWorld is from the floating origin, which is where the camera is (scene.ts).
  vec3 place = vWorld + origin;
  float fade = 1.0 - smoothstep(top - ${FADE.toFixed(1)}, top, place.y);
  // The wall's own horizontal measure: whichever of x and z runs along it.
  vec2 along = vec2(abs(vSide.x) > abs(vSide.y) ? place.z : place.x, place.y);
  // Long sides of the perimeter can cross the far clip plane. Fade them into the
  // same fog as the ground before they are clipped, leaving the nearby grid intact.
  float range = distance(eye, vWorld);
  fade *= 1.0 - smoothstep(fogRange.x, fogRange.y, range);
  float width = 0.15 + range * 0.0015;
  float close = 1.0 - smoothstep(near * 0.15, near, distance(aircraft, vWorld));
  float lines = grid(along, 10.0, width) * close;
  float veil = 0.32 * max(close, seen * smoothstep(${VEIL_NONE.toFixed(1)}, ${VEIL_FULL.toFixed(1)}, place.y)); // near the aircraft at any height
  float alpha = (veil + 0.25 * close + 0.55 * lines) * fade;
  vec3 colour = mix(haze, vec3(1.0, 0.55, 0.35), lines * 0.8);
  gl_FragColor = vec4(colour, alpha);
}`;

export interface Boundary {
  /** Each frame: the active flying area, where the aircraft is, and how high the ground is. */
  update(area: Area, aircraft: Vector3, ground: (x: number, z: number) => number): void;
  dispose(): void;
}

/** haze: the colour things fade to beyond the edge (the sky's, near the horizon). */
export function createBoundary(scene: Scene, haze: Vector3): Boundary {
  // A unit square's four sides, x and z -1..1, y 0..1.
  const positions: number[] = [], indices: number[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  corners.forEach(([x0, z0], i) => {
    const [x1, z1] = corners[(i + 1) % 4], n = positions.length / 3;
    positions.push(x0, 0, z0, x1, 0, z1, x1, 1, z1, x0, 1, z0);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  const wall = new Mesh('boundary', scene);
  data.applyToMesh(wall);

  const material = new ShaderMaterial('boundary', scene, { vertexSource: vertex, fragmentSource: fragment }, {
    attributes: ['position'],
    uniforms: ['world', 'viewProjection', 'viewProjectionR', 'eye', 'origin', 'aircraft', 'haze', 'top', 'near', 'seen', 'fogRange'],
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
  material.setFloat('near', NEAR);
  material.setVector2('fogRange', new Vector2(scene.fogStart, scene.fogEnd));
  const aircraft = new Vector3(), relative = new Vector3();
  let around: Area | undefined;
  // Positions in the shader are relative to the floating origin (scene.ts): these too.
  material.onBindObservable.add(() => {
    const effect = material.getEffect();
    const camera = scene.activeCamera, origin = scene.floatingOriginOffset;
    if (camera) effect?.setVector3('eye', camera.globalPosition.subtractToRef(origin, relative));
    effect?.setFloat('seen', camera && around ? hazeSeenFrom(around, camera.globalPosition.x, camera.globalPosition.z) : 1);
    effect?.setVector3('origin', origin);
    effect?.setVector3('aircraft', aircraft.subtractToRef(origin, relative));
  });
  wall.material = material;
  wall.isPickable = false;
  wall.alwaysSelectAsActiveMesh = true; // it surrounds the camera: never culled

  const extentAt = createWallExtent();
  return {
    update(area, at, ground) {
      const { x0, x1, z0, z1 } = area, { floor: lowest, top } = extentAt(area, ground);
      // Under the far haze only what is near the aircraft shows: no pixels for the rest.
      const floor = Math.max(lowest, Math.min(VEIL_NONE, at.y - NEAR));
      wall.position.set((x0 + x1) / 2, floor, (z0 + z1) / 2);
      wall.scaling.set((x1 - x0) / 2, top - floor, (z1 - z0) / 2);
      material.setFloat('top', top);
      aircraft.copyFrom(at);
      around = area;
    },
    dispose() {
      wall.dispose();
      material.dispose();
    },
  };
}
