// The map's streets (FieldMap.streets): asphalt painted on the ground, nothing to touch. Near the
// camera the aerial photos are too coarse for a street; farther off they show it better, so it
// fades out into them. Each tile is a mesh of its own, made the first time it is near.
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FieldMap } from '@f-light/core/map';
import type { SceneryDetail } from '@f-light/core/settings';
import type { StreetKind } from '@f-light/core/streetFile';
import { detailGround } from './groundDetail';
import { noShine } from './noShine';
import { receiveShade } from './sceneryShade';
import { groundUnder, layRibbons, streetTiles, type Stretch } from './streetRibbons';
import { onPaving, pavingOf } from './worldFiles';

/** Side of a tile, m: at 125 the draws alone cost the kPad 1 ms a frame more. */
const SIDE = 250;
/** How far streets are drawn, m: they fade out over the last FADE of it. main: only the larger ones. */
const DETAIL: Record<SceneryDetail, { reach: number; main: boolean }> = {
  low: { reach: 250, main: true },
  medium: { reach: 350, main: false },
  high: { reach: 500, main: false },
  ultra: { reach: 700, main: false },
};
const FADE = 0.5;
/** The photo below shows through by the rest: its worn lanes and stains, and the light it was taken in. */
const COVER = 0.8;
const MAIN: ReadonlySet<StreetKind> = new Set<StreetKind>(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
/** Above the ground, m. */
const LIFT = 0.02;
/** ms a frame making tiles: no further one starts after it. */
const BUDGET = 1;
const NO_CLEARANCE = { ends: 0, sides: 0, other: 0 };

/** Soft at the street's edges, and gone at reach. */
class StreetFade extends MaterialPluginBase {
  private readonly reach: number;
  constructor(material: Material, reach: number) {
    super(material, 'StreetFade', 212, { STREET_FADE: false });
    this.reach = reach;
    this._enable(true);
  }
  override getClassName() { return 'StreetFade'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.STREET_FADE = true; }
  override getAttributes(attributes: string[]) { attributes.push('streetAt'); }
  override getUniforms() {
    return { ubo: [{ name: 'streetReach', size: 1, type: 'float' }], fragment: '#ifdef STREET_FADE\nuniform float streetReach;\n#endif' };
  }
  override bindForSubMesh(ubo: UniformBuffer) { ubo.updateFloat('streetReach', this.reach); }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'attribute vec2 streetAt;\nvarying vec2 vStreetAt;',
        CUSTOM_VERTEX_MAIN_END: 'vStreetAt = streetAt;',
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec2 vStreetAt;',
      // Not UPDATE_ALPHA: only materials with a picture get there.
      // Positions and the eye are both relative to the floating origin: their distance is true.
      CUSTOM_FRAGMENT_BEFORE_FOG: `
{
  float inside = vStreetAt.y - abs(vStreetAt.x);
  color.a *= ${COVER.toFixed(2)} * clamp(inside / max(0.5, 1.5 * fwidth(vStreetAt.x)), 0.0, 1.0)
    * (1.0 - smoothstep(${(1 - FADE).toFixed(2)} * streetReach, streetReach, distance(vPositionW, vEyePosition.xyz)));
}`,
    };
  }
}

interface Tile { key: string; x: number; z: number; stretches: Stretch[]; mesh?: Mesh }

/** The streets of a map on these meshes of its ground; undefined: it has none. changed: a tile came, showed or hid. */
export function createStreets(scene: Scene, map: FieldMap, terrain: readonly Mesh[], scenery: SceneryDetail, changed: () => void) {
  const { reach, main } = DETAIL[scenery];
  const streets = map.streets?.filter((s) => !main || MAIN.has(s.kind));
  if (!streets?.length || !terrain.length) return undefined;
  const paving = pavingOf(map);
  const lines = streetTiles(streets, SIDE, (x, z) => onPaving(paving, x, z, NO_CLEARANCE));
  const ground = groundUnder(terrain.map((mesh) => ({
    x: mesh.position.x, z: mesh.position.z, indices: mesh.getIndices()!,
    positions: mesh.getVerticesData(VertexBuffer.PositionKind)!, normals: mesh.getVerticesData(VertexBuffer.NormalKind)!,
  })), lines, SIDE);
  const tiles: Tile[] = [...lines].map(([key, stretches]) => {
    const [i, j] = key.split(',').map(Number);
    return { key, x: (i + 0.5) * SIDE, z: (j + 0.5) * SIDE, stretches };
  });

  const material = new StandardMaterial('streets', scene);
  material.diffuseColor = new Color3(0.4, 0.4, 0.41);
  material.specularColor = Color3.Black();
  material.transparencyMode = Material.MATERIAL_ALPHABLEND;
  // Ahead of the ground (2.5, 36), behind aprons (2, 30) and all that lies on those.
  material.zOffset = 2.2;
  material.zOffsetUnits = 33;
  noShine(material);
  new StreetFade(material, reach);
  receiveShade(material, false);
  detailGround(material, scenery, 'paving');

  const meshes = new Set<Mesh>(), wanted: Tile[] = [];
  let shown = true;

  function make(tile: Tile) {
    const { positions, normals, indices, at } = layRibbons(tile.stretches, tile.x, tile.z, ground(tile.key), LIFT);
    const mesh = new Mesh(`streets@${tile.x},${tile.z}`, scene);
    Object.assign(new VertexData(), { positions, normals, indices }).applyToMesh(mesh);
    mesh.setVerticesBuffer(new VertexBuffer(scene.getEngine(), new Float32Array(at), 'streetAt', false, false, 2));
    mesh.position.set(tile.x, 0, tile.z);
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.alphaIndex = 0; // before anything else seen through
    mesh.freezeWorldMatrix();
    tile.mesh = mesh;
    meshes.add(mesh);
  }

  const near = (tile: Tile, { x, z }: Vector3, far: number) => {
    // Its streets reach out of the tile by half a stretch and half their width.
    const dx = Math.max(0, Math.abs(x - tile.x) - SIDE / 2 - 40), dz = Math.max(0, Math.abs(z - tile.z) - SIDE / 2 - 40);
    return dx * dx + dz * dz <= far * far;
  };

  return {
    /** Its tiles made so far: disabled past their reach. */
    meshes: meshes as ReadonlySet<Mesh>,
    /** Once the camera has moved; spare: how far it may yet go before the next time, m. */
    look(eye: Vector3, spare: number) {
      wanted.length = 0;
      let any = false;
      for (const tile of tiles) {
        const on = shown && near(tile, eye, reach + spare);
        if (on && !tile.mesh) wanted.push(tile);
        if (tile.mesh && tile.mesh.isEnabled(false) !== on) { tile.mesh.setEnabled(on); any = true; }
      }
      if (any) changed();
    },
    /** Each frame: makes some of the tiles that have come near. */
    build() {
      if (!wanted.length) return;
      const until = performance.now() + BUDGET;
      while (wanted.length && performance.now() < until) make(wanted.pop()!);
      changed();
    },
    show(on: boolean) { shown = on; },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      meshes.clear();
      material.dispose();
    },
  };
}
