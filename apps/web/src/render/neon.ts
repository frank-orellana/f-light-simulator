// Neon look shared by training markers and race gates (docs/RACING.md, "Look"): Fresnel
// neon-tube materials, flat unlit ones, and a GlowLayer on the main camera only that blooms
// just the meshes added to it. Each user makes its own kit and enables its glow only while it
// shows something, so one glow pass runs at a time.
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { SceneryDetail } from '@f-light/core/settings';
import { inFront } from './field';

export type Rgb = [number, number, number];

/** GlowLayer per scenery detail: fixed texture size (0: none, on Low), blur and strength. */
export const NEON_GLOW: Record<SceneryDetail, { size: number; blur: number; intensity: number }> = {
  low: { size: 0, blur: 0, intensity: 0 },
  medium: { size: 256, blur: 20, intensity: 0.65 },
  high: { size: 512, blur: 36, intensity: 0.78 },
  ultra: { size: 1024, blur: 72, intensity: 0.78 },
};

export interface NeonKit {
  /** Null on Low: the neon then shines at full brightness without bloom. */
  glow: GlowLayer | null;
  /** Lets this mesh bloom; returns it. */
  addGlow(mesh: Mesh): Mesh;
  /** A neon tube: rim colour at grazing angles, core colour facing the camera. */
  neon(name: string, rim: Rgb, core: Rgb, alpha?: number): StandardMaterial;
  /** Unlit, one colour; depthBias draws it over the ground it lies on. */
  flat(name: string, r: number, g: number, b: number, alpha?: number, depthBias?: boolean): StandardMaterial;
  /** Turns the bloom on or off (off when nothing of this kit is shown). */
  setGlowing(on: boolean): void;
  /** Disposes the glow layer and every material made by this kit. */
  dispose(): void;
}

export function createNeon(scene: Scene, name: string, camera: Camera, quality: SceneryDetail): NeonKit {
  const q = NEON_GLOW[quality];
  const glow = q.size > 0
    ? new GlowLayer(name, scene, { camera, mainTextureFixedSize: q.size, blurKernelSize: q.blur, excludeByDefault: true })
    : null;
  if (glow) {
    glow.intensity = q.intensity;
    glow.isEnabled = false;
  }
  // Toned down under the bloom so every element keeps a coloured glow rather than white.
  const level = glow ? 0.62 : 1.0;
  const made: StandardMaterial[] = [];

  return {
    glow,
    addGlow(mesh) {
      glow?.addIncludedOnlyMesh(mesh);
      return mesh;
    },
    neon(id, rim, core, alpha = 1) {
      const m = new StandardMaterial(id, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = new Color3(level, level, level);
      const fp = new FresnelParameters();
      fp.isEnabled = true;
      fp.bias = 0.08;
      fp.power = 1.65;
      fp.leftColor = new Color3(...rim);
      fp.rightColor = new Color3(...core);
      m.emissiveFresnelParameters = fp;
      if (alpha < 1) {
        m.alpha = alpha;
        m.backFaceCulling = false;
      }
      m.freeze();
      made.push(m);
      return m;
    },
    flat(id, r, g, b, alpha = 1, depthBias = false) {
      const m = new StandardMaterial(id, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = new Color3(r, g, b);
      if (alpha < 1) {
        m.alpha = alpha;
        m.backFaceCulling = false;
      }
      if (depthBias) inFront(m);
      m.freeze();
      made.push(m);
      return m;
    },
    setGlowing(on) {
      if (glow) glow.isEnabled = on;
    },
    dispose() {
      glow?.dispose();
      for (const m of made) m.dispose();
    },
  };
}
