// A model's materials in Babylon, for the editor's view and the catalogue's pictures.
import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { CUTOUT, type Model } from '@f-light/core/model/model';
import { leafLook, type Season } from './forestTrees';
import { pictureUrl } from './modelsServer';

/** The scene's materials by name; paint makes or changes them to a model's. */
export function createPaint(scene: Scene) {
  const materials = new Map<string, PBRMaterial>();
  const textures = new Map<string, Texture>();
  const textureFor = (file: string) => {
    let t = textures.get(file);
    // As glTF's pictures: not flipped, v runs down.
    if (!t) textures.set(file, t = new Texture(pictureUrl(file), scene, { invertY: false }));
    return t;
  };
  /** The same numbers the glTF file gets (asset-pipeline/models/glb.ts), as Babylon's loader takes them; leaves in the season's colour. */
  function paint(next: Model, season: Season = 'summer') {
    for (const [name, look] of Object.entries(next.materials)) {
      let m = materials.get(name);
      if (!m) {
        materials.set(name, m = new PBRMaterial(name, scene));
        m.sideOrientation = Material.ClockWiseSideOrientation; // core's triangles go round the other way than Babylon's own
      }
      const colour = Color3.FromHexString(look.colour).toLinearSpace();
      const turned = leafLook(next, name, season);
      m.albedoColor = turned && turned !== 'bare' ? colour.multiplyByFloats(...turned) : colour;
      m.metallic = look.metal ?? 0;
      m.roughness = look.rough ?? 0.6;
      m.emissiveColor = colour.scale(look.glow ?? 0);
      m.alpha = look.opacity ?? 1;
      m.backFaceCulling = !look.bothSides;
      const cutout = !!look.texture?.cutout && m.alpha === 1;
      m.twoSidedLighting = !!look.bothSides && !cutout; // leaves: lit alike from both sides, as in the game
      m.albedoTexture = look.texture ? textureFor(look.texture.file) : null;
      if (cutout) m.albedoTexture!.hasAlpha = true; // the mode below says whether it counts
      m.transparencyMode = cutout ? Material.MATERIAL_ALPHATEST : m.alpha < 1 ? Material.MATERIAL_ALPHABLEND : Material.MATERIAL_OPAQUE;
      m.alphaCutOff = CUTOUT;
    }
  }
  return { materials, paint };
}
