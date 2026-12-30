// For a surface that does not shine: without it, every light still has each of its pixels work out
// a highlight, which its black specular colour then wipes out.
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { HAZE_FROM_EYE } from './haze';

class NoShine extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'NoShine', 229, { NO_SHINE: false }); // no other's number: two alike make two shaders, by which came first
    this._enable(true);
  }
  override getClassName() { return 'NoShine'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.NO_SHINE = true;
    defines.SPECULARTERM = false;
  }
  override getCustomCode(shaderType: string): Record<string, string> | null { return shaderType === 'fragment' ? HAZE_FROM_EYE : null; }
}

export function noShine(material: Material) { new NoShine(material); }
