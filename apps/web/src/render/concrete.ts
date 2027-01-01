// Concrete close up, on the walls that a city's tile says are of it (core cityModels.ts): dams, bridges' piers, raised roads. A model gives it one colour,
// which from near by looks like paper. It gets its grain, broad stains, the lines between the lifts it was poured in, and here and there a streak that water left
// from such a line down. Grain and stains are the ground's own picture (groundDetail.ts), laid from the side on walls and from above on what lies flat;
// their mean is nothing, so from afar the colour is the model's. Dressed stone and painted steel are `plain` and get none of it.
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { isWeakMobileGpu } from '@f-light/core/gpu';
import { CONCRETE_UNITS, CONCRETE_WALL } from './facades';
import { detailTexture } from './groundDetail';

/** The picture covers so much as grain and as stains, m, and a lift is so high (Hoover Dam's: 5 ft). */
const GRAIN = 2, STAIN = 24, LIFT = 1.5;
/** At most one streak in so much of a wall across and down, m: it starts at one of the lines there. All repeat within REPEAT. */
const APART = 1.1, FALL = 9, REPEAT = 72;
/** Whole to this far, and none past the end, m. */
const WHOLE = 350, END = 800;

class Concrete extends MaterialPluginBase {
  on = true;
  private readonly texture: Texture;
  constructor(material: StandardMaterial) {
    super(material, 'Concrete', 216, { CONCRETE: false }); // after the walls (facades.ts, 215), whose corners say what is plain
    this.texture = detailTexture(material.getScene());
    this.registerForExtraEvents = true; // hardBindForSubMesh: a frozen material's too
    this._enable(true);
  }
  override getClassName() { return 'Concrete'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.CONCRETE = true; }
  override getSamplers(samplers: string[]) { samplers.push('groundDetail'); }
  override getUniforms() { return { externalUniforms: ['concreteFrom'] }; }
  override hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
    const { effect } = subMesh, { x, y, z } = scene.floatingOriginOffset;
    if (!effect) return;
    effect.setTexture('groundDetail', this.texture);
    effect.setFloat4('concreteFrom', x % REPEAT, y % REPEAT, z % REPEAT, this.on && this.texture.isReady() ? 1 : 0);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef CONCRETE
uniform sampler2D groundDetail;
uniform highp vec4 concreteFrom;
#endif`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
#ifdef CONCRETE
if (concreteFrom.w > 0.0) {
  // The slopes across the picture are taken here and given, so that what is no concrete or far away can skip the rest.
  highp vec4 p = vec4(vPositionW + concreteFrom.xyz, vWallAt.x / ${CONCRETE_UNITS.toFixed(1)}), px = dFdx(vec4(vPositionW, p.w)), py = dFdy(vec4(vPositionW, p.w));
  float amount = vWallAt.z < ${((CONCRETE_WALL - 1000) / 2).toFixed(1)} ? 1.0 - smoothstep(${WHOLE.toFixed(1)}, ${END.toFixed(1)}, distance(vPositionW, vEyePosition.xyz)) : 0.0;
  if (amount > 0.0) {
    if (abs(normalW.y) > 0.8) {
      amount *= (textureGrad(groundDetail, p.xz / ${GRAIN.toFixed(1)}, px.xz / ${GRAIN.toFixed(1)}, py.xz / ${GRAIN.toFixed(1)}).b - 0.5) * 0.3;
    } else {
      // Along the wall, round its bends too, and by height: so the streaks run straight down it, on a slope too.
      highp vec2 at = p.wy, ax = px.wy, ay = py.wy;
      vec2 stain = textureGrad(groundDetail, at / ${STAIN.toFixed(1)}, ax / ${STAIN.toFixed(1)}, ay / ${STAIN.toFixed(1)}).gr - 0.5;
      // The line between two lifts is 5 cm wide, wider and fainter where a pixel is more; far away there is none, and no streak.
      float pixel = (abs(ax.y) + abs(ay.y)) / ${LIFT.toFixed(1)}, wide = max(0.033, pixel), near = clamp(2.0 - pixel * 3.3, 0.0, 1.0);
      float joint = (1.0 - smoothstep(0.5 * wide, wide, abs(fract(at.y / ${LIFT.toFixed(1)} + 0.5) - 0.5))) * 0.033 / wide;
      // Further away than where a pixel is 15 cm, its grain has no contrast left: not read.
      float grain = pixel < 0.1 ? textureGrad(groundDetail, at / ${GRAIN.toFixed(1)}, ax / ${GRAIN.toFixed(1)}, ay / ${GRAIN.toFixed(1)}).b - 0.5 : 0.0;
      // A streak: from which line, whether there is one, how long and how wide, all by chance (few sums, for a dam fills the screen). The stains bend its sides.
      highp float across = at.x / ${APART.toFixed(1)} + stain.y * 0.25, own = fract(floor(across) * 0.754877);
      highp float down = at.y / ${FALL.toFixed(1)} + floor(own * ${(FALL / LIFT).toFixed(1)}) * ${(LIFT / FALL).toFixed(6)};
      float chance = fract(own * own * 91.7 + mod(floor(down), ${(REPEAT / FALL).toFixed(1)}) * 0.5698);
      float streak = max(0.0, chance - 0.55) * 2.2 * max(0.0, 1.0 - abs(fract(across) - 0.5) * (9.0 - 7.0 * own)) * max(0.0, 1.0 - (1.0 - fract(down)) * (4.5 - 3.5 * chance));
      amount *= grain * 0.22 + stain.x * 0.22 - (joint * 0.1 + streak * 0.14) * near;
    }
    baseColor.rgb *= 1.0 + amount;
  }
}
#endif`,
    };
  }
}

/** Gives a material with walls (houses.ts, houseMaterial) concrete close up; the answer turns it on and off. None on a weak tablet's or phone's chip: a dam that fills the screen would take milliseconds there. */
export function concreteCloseUp(material: StandardMaterial): (on: boolean) => void {
  if (isWeakMobileGpu((material.getScene().getEngine() as Engine).getGlInfo?.().renderer)) return () => {};
  const plugin = new Concrete(material);
  return (on) => { plugin.on = on; };
}
