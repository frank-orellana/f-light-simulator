// Airliners parked at the gates (core worldAeroways.ts, WorldGate.stand): instances of a mesh a size,
// from the library's models, and past NEAR one plain shape for all of them. Only those within reach
// are in the instances: written again once the camera has moved MOVED, so what is far costs nothing.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { airlinerModel, paintedMaterial, type ParkedAirliner } from '@f-light/core/model/airliners';
import { withoutCovered } from '@f-light/core/model/covered';
import type { Detail } from '@f-light/core/levels';
import { modelMeshes } from '@f-light/core/model/mesh';
import type { SceneryDetail } from '@f-light/core/settings';
import type { StandSize } from '@f-light/core/worldAeroways';
import { noShine } from './noShine';
import { receiveShade } from './sceneryShade';
import { standInFor } from './standIns';

/** How far each is drawn in full (0: never), as a low model, and at all, m. */
const REACH: Record<SceneryDetail, { full: number; low: number; far: number }> = {
  low: { full: 0, low: 250, far: 1500 },
  medium: { full: 0, low: 400, far: 2500 },
  high: { full: 120, low: 700, far: 3500 },
  ultra: { full: 200, low: 1000, far: 3500 },
};
const MOVED = 30;
/** What of the narrow one's low model stands for every size far off, and how long the sizes are beside it. */
const FAR_PARTS = ['fuselagePlain', 'wingPlain', 'finPlain', 'tailplanePlain'];
const LENGTH: Record<StandSize, number> = { regional: 31 / 39.5, narrow: 1, wide: 63 / 39.5 };
/** These paints under the game's sun are lighter than the models' own. */
const DIM = 0.8;

/** What has this for red takes its instance's paint: every colour in one draw. */
const PAINTED = -1;
class Paint extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'AirlinerPaint', 220, { AIRLINER_PAINT: false });
    this._enable(true);
  }
  override getClassName() { return 'AirlinerPaint'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.AIRLINER_PAINT = true; }
  override getAttributes(attributes: string[]) { attributes.push('paint'); }
  override getCustomCode(shaderType: string): Record<string, string> {
    return shaderType !== 'vertex' ? {} : {
      CUSTOM_VERTEX_DEFINITIONS: `#ifdef AIRLINER_PAINT
attribute vec3 paint;
#endif`,
      CUSTOM_VERTEX_MAIN_END: `#if defined(AIRLINER_PAINT) && defined(VERTEXCOLOR)
  if (vColor.r < 0.0) vColor.rgb = paint;
#endif`,
    };
  }
}

export function createParkedAirliners(scene: Scene) {
  const tiles = new Map<string, readonly ParkedAirliner[]>(), made = new Map<string, Mesh>();
  const material = new StandardMaterial('parkedAirliners', scene);
  material.specularColor = Color3.Black();
  noShine(material);
  new Paint(material);
  receiveShade(material, true);
  standInFor(scene, material, { colours: true, copies: true, shadows: true });
  let scenery: SceneryDetail = 'medium', enabled = true, stale = false, version = 0, casting = '';
  let atX = Infinity, atZ = Infinity;
  const one = new Vector3(1, 1, 1), turn = new Quaternion(), place = new Vector3(), matrix = new Matrix(), scale = new Vector3(), colour = new Color3();

  function meshOf(size: StandSize, detail: Detail, far: boolean): Mesh {
    const key = far ? 'far' : `${size} ${detail}`;
    let mesh = made.get(key);
    if (mesh) return mesh;
    const model = airlinerModel(size), painted = paintedMaterial(model), positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
    // A square-edged body will do far off.
    const plain = () => ({ ...model, parts: model.parts.filter((p) => FAR_PARTS.includes(p.id))
      .map((p) => (p.shape === 'loft' ? { ...p, sections: p.sections.map((s) => ({ ...s, round: 0 })) } : p)) });
    for (const part of far ? modelMeshes(plain(), 'low') : withoutCovered(modelMeshes(model, detail).filter((p) => p.seen !== 'never'), model.materials)) {
      const from = positions.length / 3, { r, g, b } = Color3.FromHexString(model.materials[part.material].colour).scale(DIM);
      for (const v of part.positions) positions.push(v);
      for (const v of part.normals) normals.push(v);
      for (let i = 0; i < part.positions.length; i += 3) colors.push(part.material === painted ? PAINTED : r, g, b, 1);
      for (const i of part.indices) indices.push(i + from);
    }
    mesh = new Mesh(`parkedAirliners:${key}`, scene);
    Object.assign(new VertexData(), { positions, normals, colors, indices }).applyToMesh(mesh);
    mesh.material = material;
    mesh.sideOrientation = Material.ClockWiseSideOrientation;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    made.set(key, mesh);
    return mesh;
  }

  function write(x: number, z: number) {
    const { full, low, far } = REACH[scenery], shown = new Map<Mesh, { matrices: number[]; paints: number[] }>();
    let near = '';
    if (enabled) for (const parked of tiles.values()) for (const p of parked) {
      const away = Math.hypot(p.x - x, p.z - z);
      if (away > far) continue;
      const plain = away > low, mesh = plain ? meshOf('narrow', 'low', true) : meshOf(p.size, away < full ? 'high' : 'low', false);
      let on = shown.get(mesh);
      if (!on) shown.set(mesh, on = { matrices: [], paints: [] });
      if (!plain) near += `${p.x},${p.z} `;
      Quaternion.RotationYawPitchRollToRef(p.heading, 0, 0, turn);
      // Counted from where the camera is, for the numbers to stay small.
      Matrix.ComposeToRef(plain ? scale.setAll(LENGTH[p.size]) : one, turn, place.set(p.x - x, p.y, p.z - z), matrix);
      on.matrices.push(...matrix.asArray());
      Color3.FromHexString(p.paint).scaleToRef(DIM, colour);
      on.paints.push(colour.r, colour.g, colour.b);
    }
    for (const mesh of made.values()) {
      const on = shown.get(mesh);
      mesh.setEnabled(!!on);
      if (!on) continue;
      mesh.position.set(x, 0, z);
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(on.matrices), 16, true);
      mesh.thinInstanceSetBuffer('paint', new Float32Array(on.paints), 3, true);
      mesh.thinInstanceRefreshBoundingInfo(true);
    }
    if (near !== casting) { casting = near; version++; }
  }

  return {
    /** Goes up when what casts shadows changes. */
    get version() { return version; },
    /** Those near enough to cast shadows. */
    casters: (): Mesh[] => [...made].filter(([key, mesh]) => key !== 'far' && mesh.isEnabled(false)).map(([, mesh]) => mesh),
    setScenery(next: SceneryDetail) { scenery = next; stale = true; },
    setEnabled(on: boolean) { if (enabled !== on) { enabled = on; stale = true; } },
    /** Those of a tile; none: it is gone. */
    set(tile: string, parked: readonly ParkedAirliner[]) {
      if (parked.length) tiles.set(tile, parked);
      else if (!tiles.delete(tile)) return;
      stale = true;
    },
    update(x: number, z: number) {
      if (!stale && Math.hypot(x - atX, z - atZ) < MOVED) return;
      if (!tiles.size && !made.size) return;
      stale = false;
      atX = x;
      atZ = z;
      write(x, z);
    },
    dispose() {
      for (const mesh of made.values()) mesh.dispose();
      material.dispose();
    },
  };
}
