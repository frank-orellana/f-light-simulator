// Scenery that fades out with distance instead of popping: past `from` metres from the
// camera a growing share of its pixels is dropped in a fixed screen pattern (dither), until
// none is left at `to`. Cut-out, not transparent, so nothing needs sorting. The meshes are
// still drawn as far as their tiles show (field.ts): set those past `to`.
// A level of detail can also fade in, between inFrom and inTo: with the same range as the
// fade-out of the level before it, the two dithers are each other's complement, so every
// pixel shows one or the other.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

class DistanceFade extends MaterialPluginBase {
  constructor(material: Material, private readonly range: [number, number, number, number]) {
    super(material, 'DistanceFade', 210, { DISTANCE_FADE: false });
    this._enable(true);
  }

  override getClassName() { return 'DistanceFade'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.DISTANCE_FADE = true; }
  override getUniforms() {
    return {
      ubo: [{ name: 'fadeRange', size: 4, type: 'vec4' }],
      fragment: `#ifdef DISTANCE_FADE
uniform vec4 fadeRange;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4('fadeRange', ...this.range);
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
      // Positions and the eye are both relative to the floating origin: their distance is true.
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
#ifdef DISTANCE_FADE
  {
    float seen = distance(vPositionW, vEyePosition.xyz);
    float shown = (seen - fadeRange.x) / (fadeRange.y - fadeRange.x);
    float gone = (seen - fadeRange.z) / (fadeRange.w - fadeRange.z);
    if (shown < 1.0 || gone > 0.0) {
      // A 4 x 4 Bayer dither: 16 thresholds spread evenly over 0..1, built from the 2 x 2 one.
      vec2 cell = mod(floor(gl_FragCoord.xy), 4.0), low = mod(cell, 2.0), high = floor(cell / 2.0);
      float bayer = (4.0 * (2.0 * mod(low.x + low.y, 2.0) + low.y) + 2.0 * mod(high.x + high.y, 2.0) + high.y) / 16.0 + 1.0 / 32.0;
      if (shown < bayer || gone >= bayer) discard;
    }
  }
#endif`,
    };
  }
}

/**
 * Fades the material out between from and to metres from the camera, and in between inFrom
 * and inTo (by default it is there from the start).
 */
export function fadeWithDistance(material: Material, from: number, to: number, inFrom = -2, inTo = -1) {
  new DistanceFade(material, [inFrom, inTo, from, to]);
}
