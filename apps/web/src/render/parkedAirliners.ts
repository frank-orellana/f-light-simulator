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
import type { ParkedAirliner } from '@f-light/core/model/airliners';
import type { SceneryDetail } from '@f-light/core/settings';
import type { StandSize } from '@f-light/core/worldAeroways';
import { reportAsyncError } from '../platform/errors';
import { airlinerShape, DIM, type AirlinerKind, type AirlinerShape } from './airlinerShape';
import type { ShapeAnswer } from './airlinerWorker';
import type { BuildQueue } from './buildQueue';
import { noShine } from './noShine';
import { receiveShade } from './sceneryShade';
import { standInFor } from './standIns';
import { whileWaiting } from './worldFiles';

/** How far each is drawn in full (0: never), as a low model, and at all, m. */
const REACH: Record<SceneryDetail, { full: number; low: number; far: number }> = {
  low: { full: 0, low: 250, far: 1500 },
  medium: { full: 0, low: 400, far: 2500 },
  high: { full: 120, low: 700, far: 3500 },
  ultra: { full: 200, low: 1000, far: 3500 },
};
const MOVED = 30;
/** How long the sizes are beside the narrow one, whose plain shape stands for all far off. */
const LENGTH: Record<StandSize, number> = { regional: 31 / 39.5, narrow: 1, wide: 63 / 39.5 };

/** Gives what has a red below 0 (airlinerShape.ts) its instance's paint: every colour in one draw. */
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

export function createParkedAirliners(scene: Scene, builds: BuildQueue) {
  const tiles = new Map<string, readonly ParkedAirliner[]>(), made = new Map<AirlinerKind, Mesh>();
  const material = new StandardMaterial('parkedAirliners', scene);
  material.specularColor = Color3.Black();
  noShine(material);
  new Paint(material);
  receiveShade(material, true);
  standInFor(scene, material, { colours: true, copies: true, shadows: true });
  let scenery: SceneryDetail = 'medium', enabled = true, stale = false, version = 0, casting = '';
  let atX = Infinity, atZ = Infinity;
  const one = new Vector3(1, 1, 1), turn = new Quaternion(), place = new Vector3(), matrix = new Matrix(), scale = new Vector3(), colour = new Color3();

  /** Those asked for, here or not. */
  const asked = new Set<AirlinerKind>(), coming = new Map<AirlinerKind, () => void>();
  let worker: Worker | undefined, gone = false;

  /** Has one made by the worker, or by the page where there is none; drawn once it is there. */
  function ask(kind: AirlinerKind) {
    if (asked.has(kind)) return;
    asked.add(kind);
    // Those in full are not waited for by the loading screen: the low one stands there meanwhile.
    const here = new Promise<void>((done) => { coming.set(kind, done); });
    if (!kind.endsWith('high')) whileWaiting(here).catch(reportAsyncError);
    try {
      worker ??= startWorker();
      worker.postMessage(kind);
    } catch {
      withoutWorker();
    }
  }

  function startWorker() {
    const one = new Worker(new URL('./airlinerWorker.ts', import.meta.url), { type: 'module' });
    one.onerror = withoutWorker;
    one.onmessage = ({ data: { kind, shape } }: MessageEvent<ShapeAnswer>) => { make(kind, () => shape); };
    return one;
  }

  function withoutWorker() {
    // What is asked for later starts another: this one would not answer.
    worker?.terminate();
    worker = undefined;
    for (const kind of coming.keys()) make(kind, () => airlinerShape(kind));
  }

  function make(kind: AirlinerKind, shapeOf: () => AirlinerShape) {
    builds.add({}, () => {
      const done = coming.get(kind);
      if (!done || gone) return;
      coming.delete(kind);
      made.set(kind, meshOf(kind, shapeOf()));
      stale = true;
      done();
      if (!coming.size) { worker?.terminate(); worker = undefined; }
    });
  }

  function meshOf(kind: AirlinerKind, shape: AirlinerShape): Mesh {
    const mesh = new Mesh(`parkedAirliners:${kind}`, scene);
    Object.assign(new VertexData(), shape).applyToMesh(mesh);
    mesh.material = material;
    mesh.sideOrientation = Material.ClockWiseSideOrientation;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.setEnabled(false); // until write has put some there
    return mesh;
  }

  function write(x: number, z: number) {
    const { full, low, far } = REACH[scenery], shown = new Map<Mesh, { matrices: number[]; paints: number[] }>();
    let near = '';
    const sizes = new Set([...tiles.values()].flatMap((parked) => parked.map((p) => p.size)));
    if (sizes.size) ask('far');
    for (const size of sizes) ask(`${size} low`);
    if (full) for (const size of sizes) ask(`${size} high`);
    if (enabled) for (const parked of tiles.values()) for (const p of parked) {
      const away = Math.hypot(p.x - x, p.z - z);
      if (away > far) continue;
      // The one for so far, or the next plainer one until that is made.
      const kinds: AirlinerKind[] = ['far'];
      if (away <= low) kinds.unshift(`${p.size} low`);
      if (away < full) kinds.unshift(`${p.size} high`);
      const kind = kinds.find((k) => made.has(k));
      if (!kind) continue;
      const plain = kind === 'far', mesh = made.get(kind)!;
      let on = shown.get(mesh);
      if (!on) shown.set(mesh, on = { matrices: [], paints: [] });
      if (!plain) near += `${kind} ${p.x},${p.z} `;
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
      gone = true;
      worker?.terminate();
      for (const done of coming.values()) done();
      for (const mesh of made.values()) mesh.dispose();
      material.dispose();
    },
  };
}
