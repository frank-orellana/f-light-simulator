// A pillar of light over a spot on the ground: a ring round it, a see-through column and a thin
// beam to find it from afar. The missions mark their zones with it (missionMarkers.ts), and
// free flight its start (createStartPillar). Unlit and out of the fog, as guidance should be.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '@f-light/core/math';

/** How high a column stands over a zone that counts at any height, m. */
const COLUMN = 30;
/** How high the beam over a zone or gate reaches, to find it from afar, m. */
const BEAM = 80;

/** What a pillar is drawn with, in one colour. */
export interface PillarMaterials { solid: StandardMaterial; glass: StandardMaterial; beam: StandardMaterial }

export function unlit(scene: Scene, name: string, hex: string, alpha = 1): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.emissiveColor = Color3.FromHexString(hex);
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  if (alpha < 1) {
    mat.alpha = alpha;
    mat.backFaceCulling = false; // seen from inside too
    mat.disableDepthWrite = true; // what is behind it still draws
  }
  return mat;
}

export const pillarMaterials = (scene: Scene, name: string, hex: string): PillarMaterials => ({
  solid: unlit(scene, `${name}Solid`, hex), glass: unlit(scene, `${name}Glass`, hex, 0.13), beam: unlit(scene, `${name}Beam`, hex, 0.35),
});

/** A piece of guidance: under its parent, never picked, out of the fog. */
export function part<T extends Mesh>(mesh: T, mat: StandardMaterial, parent: TransformNode): T {
  mesh.material = mat;
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.applyFog = false;
  return mesh;
}

export function lightBeam([x, y, z]: Vec3, thick: number, mat: StandardMaterial, parent: TransformNode): Mesh {
  const mesh = part(MeshBuilder.CreateCylinder('lightBeam', { height: BEAM, diameter: thick, tessellation: 12 }, parent.getScene()), mat, parent);
  mesh.position.set(x, y + BEAM / 2, z);
  return mesh;
}

/** The pillar over a spot; column: its height, 0 for none. Returns its beam. */
export function lightPillar([x, y, z]: Vec3, radius: number, mats: PillarMaterials, parent: TransformNode, column = COLUMN): Mesh {
  const scene = parent.getScene();
  const ring = part(MeshBuilder.CreateTorus('lightRing', { diameter: 2 * radius, thickness: Math.min(1.2, Math.max(0.15, 0.04 * radius)), tessellation: 64 }, scene), mats.solid, parent);
  ring.position.set(x, y + 0.2, z);
  if (column) {
    const glass = part(MeshBuilder.CreateCylinder('lightColumn', { height: column, diameter: 2 * radius, tessellation: 48, cap: Mesh.NO_CAP }, scene), mats.glass, parent);
    glass.position.set(x, y + column / 2, z);
  }
  return lightBeam([x, y, z], Math.min(2, Math.max(0.3, 0.05 * radius)), mats.beam, parent);
}

export interface StartPillar {
  /** The scene it is drawn in: a new renderer's needs a new pillar. */
  readonly scene: Scene;
  /** Stands it at the start, for an aircraft of this size; null hides it. */
  update(start: Vec3 | null, fullSize: boolean): void;
  dispose(): void;
}

/** The start's, for an RC aircraft, m; a full-size one's pillar is this many times as large, as it is seen from kilometres away. */
const START_RADIUS = 3, FULL_SIZE = 4;

/** Free flight's start, in the yellow of the arrow that points to it (ui/osd/OsdHomeArrow.vue). */
export function createStartPillar(scene: Scene): StartPillar {
  const mats = pillarMaterials(scene, 'start', '#ffd34d');
  for (const mat of Object.values(mats)) mat.freeze(); // never changed
  const root = new TransformNode('startPillar', scene);
  lightPillar([0, 0, 0], START_RADIUS, mats, root);
  root.setEnabled(false);
  return {
    scene,
    update(start, fullSize) {
      root.setEnabled(!!start);
      if (!start) return;
      // Still, but for another start, or finer ground under it.
      const at = root.position, size = fullSize ? FULL_SIZE : 1;
      if (at.x !== start[0] || at.y !== start[1] || at.z !== start[2]) at.set(...start);
      if (root.scaling.x !== size) root.scaling.setAll(size);
    },
    dispose() {
      root.dispose();
      for (const mat of Object.values(mats)) mat.dispose();
    },
  };
}
