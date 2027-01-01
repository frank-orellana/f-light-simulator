// Concrete close up, on what has a plain wall: dams, bridges' piers, monuments. A model gives it one colour, which from near by looks like
// paper. It gets its grain, the streaks that rain leaves down it and the lines between the lifts it was poured in. The patterns are the ground's own picture
// (groundDetail.ts), laid from the side on walls and from above on what lies flat; their mean is nothing, so from afar the colour is the model's.
// Painted things, such as an orange bridge, are told by their colour and stay plain.
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { isWeakMobileGpu } from '@f-light/core/gpu';
import { detailTexture } from './groundDetail';

/** The grain's picture covers so much, m, the streaks' so much across and down, and a lift is so high (Hoover Dam's: 5 ft). All repeat within REPEAT. */
const GRAIN = 2, ACROSS = 16, DOWN = 96, LIFT = 1.5, REPEAT = 96;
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
  highp vec3 p = vPositionW + concreteFrom.xyz, px = dFdx(vPositionW), py = dFdy(vPositionW);
  float amount = 1.0 - smoothstep(${WHOLE.toFixed(1)}, ${END.toFixed(1)}, distance(vPositionW, vEyePosition.xyz));
  float most = max(baseColor.r, max(baseColor.g, baseColor.b)), least = min(baseColor.r, min(baseColor.g, baseColor.b));
  amount *= 1.0 - smoothstep(0.25, 0.4, (most - least) / max(most, 0.05));
  // The slopes across the picture are given, so that what is no concrete or far away can skip this.
  if ((int(vWallAt.w + 0.5) & 7) == 0 && amount > 0.0) {
    if (abs(normalW.y) > 0.8) {
      amount *= (textureGrad(groundDetail, p.xz / ${GRAIN.toFixed(1)}, px.xz / ${GRAIN.toFixed(1)}, py.xz / ${GRAIN.toFixed(1)}).b - 0.5) * 0.4;
    } else {
      // Along the wall, level, and by height: so the streaks run straight down it, on a slope too. A curved wall's flat pieces each begin anew, as it was poured in columns.
      highp vec2 level = normalize(vec2(normalW.z, -normalW.x));
      highp vec2 at = vec2(dot(p.xz, level), p.y), ax = vec2(dot(px.xz, level), px.y), ay = vec2(dot(py.xz, level), py.y);
      const vec2 streak = vec2(${(1 / ACROSS).toFixed(6)}, ${(1 / DOWN).toFixed(6)});
      float grain = textureGrad(groundDetail, at / ${GRAIN.toFixed(1)}, ax / ${GRAIN.toFixed(1)}, ay / ${GRAIN.toFixed(1)}).b - 0.5;
      float rain = textureGrad(groundDetail, at * streak, ax * streak, ay * streak).g - 0.5;
      // The joint is 5 cm wide, wider and fainter where a pixel is more.
      float pixel = (abs(ax.y) + abs(ay.y)) / ${LIFT.toFixed(1)}, wide = max(0.033, pixel);
      float joint = (1.0 - smoothstep(0.5 * wide, wide, abs(fract(at.y / ${LIFT.toFixed(1)} + 0.5) - 0.5))) * 0.033 / wide * (1.0 - smoothstep(0.3, 0.6, pixel));
      amount *= grain * 0.35 + rain * 0.3 - joint * 0.12;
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
