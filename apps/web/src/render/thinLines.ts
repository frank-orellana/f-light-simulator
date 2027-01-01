// Painted lines that are thinner than a pixel from afar, as a taxiway's yellow one (0.28 m) is from 300 m on. Drawn as they are, each
// pixel has the line or not, by where its middle falls: rows of dots that move with the camera, with FXAA too, and with 4
// samples a pixel a little later. Here each corner goes out to the side, as far as the picture needs to hold the line and half a pixel
// beside it; and each pixel takes as much paint as the line covers of it. So a line grows fainter with the distance, never
// wider, and its edges are smooth near by too, at any antialiasing. No triangle and no draw more.
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';

/** The attribute that says where a line's corner is: Shapes.sides (onGround.ts). */
export const SIDE = 'lineSide';
/** Pixels beside the line that it reaches over, a little more than half of one. */
const BESIDE = 0.6;
/** At most so many times as wide: what is thinner yet has no paint left to see, and would reach far over the grass. */
const WIDEST = 40;

class ThinLines extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'ThinLines', 214, { THIN_LINES: false });
    this.registerForExtraEvents = true; // hardBindForSubMesh: a frozen material's too
    this._enable(true);
  }
  override getClassName() { return 'ThinLines'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.THIN_LINES = true; }
  override getAttributes(attributes: string[]) { attributes.push(SIDE); }
  override getUniforms() { return { externalUniforms: ['halfPicture'] }; }
  override hardBindForSubMesh(_ubo: UniformBuffer, _scene: Scene, engine: AbstractEngine, { effect }: SubMesh) {
    effect?.setFloat2('halfPicture', engine.getRenderWidth() / 2, engine.getRenderHeight() / 2);
  }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType !== 'vertex') {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: 'varying highp float vLineAt;',
        CUSTOM_FRAGMENT_BEFORE_FOG: `{
          // In pixels: how far from the line's middle, and half its width.
          highp float wide = 1.0 / max(length(vec2(dFdx(vLineAt), dFdy(vLineAt))), 1e-5), off = vLineAt * wide;
          color.a *= clamp(min(off + 0.5, wide) - max(off - 0.5, -wide), 0.0, 1.0);
        }`,
      };
    }
    return {
      CUSTOM_VERTEX_DEFINITIONS: `attribute vec3 ${SIDE};\nvarying highp float vLineAt;\nuniform highp vec2 halfPicture;`,
      // The line's way is square to its side; in VR's one pass the left eye's picture does for both.
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `{
        highp vec4 eyeAt = viewProjection * worldPos, aside = viewProjection * vec4(${SIDE}.x, 0.0, ${SIDE}.y, 0.0), ahead = viewProjection * vec4(-${SIDE}.y, 0.0, ${SIDE}.x, 0.0);
        float wider = 1.0;
        if (eyeAt.w > 0.0) {
          highp vec2 across = (aside.xy * eyeAt.w - eyeAt.xy * aside.w) * halfPicture, along = (ahead.xy * eyeAt.w - eyeAt.xy * ahead.w) * halfPicture;
          highp float thick = abs(across.x * along.y - across.y * along.x) / max(length(along), 1e-9) / (eyeAt.w * eyeAt.w);
          wider = min(1.0 + ${BESIDE.toFixed(2)} / max(thick, 1e-6), ${WIDEST.toFixed(1)});
        }
        worldPos.xz += ${SIDE}.xy * ${SIDE}.z * (wider - 1.0);
        vLineAt = ${SIDE}.z * wider;
      }`,
    };
  }
}

/** Draws a material's lines so; its meshes have SIDE. Before its shader is made. */
export function thinLines(material: Material) {
  material.transparencyMode = Material.MATERIAL_ALPHABLEND;
  new ThinLines(material);
}
