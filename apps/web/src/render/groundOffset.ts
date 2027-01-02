// The ground is drawn some steps of the depth buffer back, to lie under the streets and aeroways on it. Far out
// nothing lies on it any more, and there are few steps left there: with a near plane as close as an RC aircraft's own
// camera (0.02 m), 80 at 4 km. Hills there would all be pushed to the far end, at one depth, and those behind would
// show through. So past those streets and aeroways the offset fades out.
// Seen along the ground, most of the offset is for its slope: how much farther the next pixel is. A skirt (core terrainMesh.ts,
// groundBuilder.ts) stands upright, so it has none, and came before the paving over its upper edge: rows of dashes one pixel
// high. Its corners are marked, by a normal half as long, and go as far back as the ground it hangs from.
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';

/** Metres out to which the ground keeps its whole offset: as far as aeroways are drawn (worldAeroways.ts). */
const WHOLE_TO = 3500;
/** Clip space runs from -w to w, and a depth buffer has 24 bits: one step is this times w. */
export const DEPTH_STEP = 2 / 2 ** 24;
/** A skirt goes back by so much of what the slope does to the ground: its own normal is the ground's only about. Nothing but sky is behind it. */
const SKIRT = 1.5;

class GroundOffset extends MaterialPluginBase {
  private readonly slope: number;
  private readonly units: number;
  constructor(material: Material, slope: number, units: number) {
    super(material, 'GroundOffset', 232, { GROUND_BACK: 0 });
    this.slope = slope;
    this.units = units;
    this.registerForExtraEvents = true; // hardBindForSubMesh: a frozen material's too
    this._enable(true);
  }
  override getClassName() { return 'GroundOffset'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.GROUND_BACK = this.units; }
  override getUniforms() { return { externalUniforms: ['skirtBack'] }; }
  override hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, engine: AbstractEngine, { effect }: SubMesh) {
    const m = scene.getProjectionMatrix().m;
    effect?.setFloat('skirtBack', 2 * SKIRT * this.slope * Math.abs(m[14] / m[5]) / engine.getRenderHeight());
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    // Takes back what the fixed offset is too much. It never uses more than half of the steps left.
    return {
      CUSTOM_VERTEX_DEFINITIONS: 'uniform highp float skirtBack;',
      CUSTOM_VERTEX_MAIN_END: `{
        float groundStep = ${DEPTH_STEP.toExponential(8)} * gl_Position.w;
        float groundFar = ${WHOLE_TO.toFixed(1)} / max(gl_Position.w, ${WHOLE_TO.toFixed(1)});
        float groundBack = min(float(GROUND_BACK) * groundFar * groundFar, 0.5 * (gl_Position.w - gl_Position.z) / groundStep);
        gl_Position.z -= (float(GROUND_BACK) - max(groundBack, 0.0)) * groundStep;
        if (dot(normal, normal) < 0.5) {
          // What a pixel's step up or across the picture is in depth on the plane that the ground lies in.
          vec3 groundUp = mat3(view) * vNormalW;
          float skirtSlope = max(abs(groundUp.x), abs(groundUp.y)) / max(abs(dot(groundUp, (view * worldPos).xyz)), 0.01);
          float back = skirtBack * skirtSlope * groundFar * groundFar * gl_Position.w;
          gl_Position.z += gl_Position.w > 0.0 ? min(back, 0.5 * max(gl_Position.w - gl_Position.z, 0.0)) : back;
        }
      }`,
    };
  }
}

/** Draws a ground's material this much back in depth; units: steps, fewer far out. Before its shader is made. */
export function setBack(material: Material, slope: number, units: number) {
  material.zOffset = slope;
  material.zOffsetUnits = units;
  new GroundOffset(material, slope, units);
}

/**
 * As a mesh of the ground is about to be drawn: no more back for its slope once all of it is far out. Seen along the
 * ground there, a pixel is hundreds of metres deep, and three times that let what is behind a ridge show through it.
 */
export function slopeBack(mesh: AbstractMesh, slope: number) {
  const scene = mesh.getScene(), { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
  const eye = scene.activeCamera!.globalPosition, reach = WHOLE_TO + radiusWorld;
  const far = (centerWorld.x - eye.x) ** 2 + (centerWorld.y - eye.y) ** 2 + (centerWorld.z - eye.z) ** 2 > reach * reach;
  scene.getEngine().setZOffset(far ? 0 : slope);
}
