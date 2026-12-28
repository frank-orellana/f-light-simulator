// The ground is drawn some steps of the depth buffer back, to lie under the streets and aeroways on it. Far out
// nothing lies on it any more, and there are few steps left there: with a near plane as close as an RC aircraft's own
// camera (0.02 m), 80 at 4 km. Hills there would all be pushed to the far end, at one depth, and those behind would
// show through. So past those streets and aeroways the offset fades out.
import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';

/** Metres out to which the ground keeps its whole offset: as far as aeroways are drawn (worldAeroways.ts). */
const WHOLE_TO = 3500;
/** Clip space runs from -w to w, and a depth buffer has 24 bits: one step is this times w. */
const STEP = 2 / 2 ** 24;

class GroundOffset extends MaterialPluginBase {
  private readonly units: number;
  constructor(material: Material, units: number) {
    super(material, 'GroundOffset', 232, { GROUND_BACK: 0 });
    this.units = units;
    this._enable(true);
  }
  override getClassName() { return 'GroundOffset'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.GROUND_BACK = this.units; }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    // Takes back what the fixed offset is too much. It never uses more than half of the steps left.
    return {
      CUSTOM_VERTEX_MAIN_END: `{
        float groundStep = ${STEP.toExponential(8)} * gl_Position.w;
        float groundFar = ${WHOLE_TO.toFixed(1)} / max(gl_Position.w, ${WHOLE_TO.toFixed(1)});
        float groundBack = min(float(GROUND_BACK) * groundFar * groundFar, 0.5 * (gl_Position.w - gl_Position.z) / groundStep);
        gl_Position.z -= (float(GROUND_BACK) - max(groundBack, 0.0)) * groundStep;
      }`,
    };
  }
}

/** Draws a ground's material this much back in depth; units: steps, fewer far out. Before its shader is made. */
export function setBack(material: Material, slope: number, units: number) {
  material.zOffset = slope;
  material.zOffsetUnits = units;
  new GroundOffset(material, units);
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
