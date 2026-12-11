// Scenery that fades out with distance instead of popping: past `from` metres from the
// camera a growing share of its pixels is dropped in a fixed screen pattern (dither), until
// none is left at `to`. Cut-out, not transparent, so nothing needs sorting. The meshes are
// still drawn as far as their tiles show (field.ts): set those past `to`.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

class DistanceFade extends MaterialPluginBase {
  constructor(material: Material, private readonly from: number, private readonly to: number) {
    super(material, 'DistanceFade', 210, { DISTANCE_FADE: false });
    this._enable(true);
  }

  override getClassName() { return 'DistanceFade'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.DISTANCE_FADE = true; }
  override getUniforms() {
    return {
      ubo: [{ name: 'fadeRange', size: 2, type: 'vec2' }],
      fragment: `#ifdef DISTANCE_FADE
uniform vec2 fadeRange;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat2('fadeRange', this.from, this.to);
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
      // Positions and the eye are both relative to the floating origin: their distance is true.
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
#ifdef DISTANCE_FADE
  {
    float gone = (distance(vPositionW, vEyePosition.xyz) - fadeRange.x) / (fadeRange.y - fadeRange.x);
    if (gone > 0.0) {
      // A 4 x 4 Bayer dither: 16 thresholds spread evenly over 0..1, built from the 2 x 2 one.
      vec2 cell = mod(floor(gl_FragCoord.xy), 4.0), low = mod(cell, 2.0), high = floor(cell / 2.0);
      float bayer = (4.0 * (2.0 * mod(low.x + low.y, 2.0) + low.y) + 2.0 * mod(high.x + high.y, 2.0) + high.y) / 16.0 + 1.0 / 32.0;
      if (gone >= bayer) discard;
    }
  }
#endif`,
    };
  }
}

/** Fades the material out between from and to metres from the camera. */
export function fadeWithDistance(material: Material, from: number, to: number) {
  new DistanceFade(material, from, to);
}
