// The catalogue's pictures: each model drawn once, small, when it first comes into sight, and the
// looked at one large and turning. Drawn here from the model itself, so there are no picture files
// to keep up to date.
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { withoutCovered } from '@f-light/core/model/covered';
import { modelMeshes, type Pieces } from '@f-light/core/model/mesh';
import type { Model } from '@f-light/core/model/model';
import { modelBounds } from '@f-light/core/model/solids';
import { eachFrame } from '@web/platform/eachFrame';
import { renderScene } from '@web/render/frames';
import { hasSeasons, leafLook, type Season } from './forestTrees';
import { createPaint } from './modelPaint';
import { piecesOf } from './modelPieces';

const SIZE = { width: 264, height: 192 };
const FOV = 0.5;
/** The large picture's size, and how fast it turns, rad/s. */
const LARGE = { width: 600, height: 440 };
const TURN = 0.5;
/** A small picture whose shaders or textures are not there by then is given up, ms: the others wait for it. */
const READY_MS = 30_000;

function studio() {
  const canvas = Object.assign(document.createElement('canvas'), SIZE);
  // Babylon keeps two things for the whole page that the track view beside this one needs: precise
  // matrices, which the last engine made decides, and its floating origin, which an engine ends when
  // its last scene goes. So this one is precise too, and always has a scene.
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, useHighPrecisionMatrix: true });
  new Scene(engine);
  /** One model, alone in a scene of its own. */
  function stage(model: Model, pieces: Pieces | undefined, season: Season) {
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.16, 0.23, 0.3, 1);
    const sky = new HemisphericLight('sky', Vector3.Up(), scene);
    sky.groundColor = new Color3(0.45, 0.47, 0.5);
    new DirectionalLight('sun', new Vector3(-0.35, -1, -0.65), scene).intensity = 2.2;
    const { materials, paint } = createPaint(scene);
    paint(model, season);
    for (const part of withoutCovered(modelMeshes(model, 'high', pieces), model.materials)) {
      if (part.seen === 'never' || part.seen === 'pilot' || leafLook(model, part.material, season) === 'bare') continue;
      const mesh = new Mesh(part.part, scene);
      Object.assign(new VertexData(), {
        positions: part.positions, normals: part.normals, uvs: part.uvs, indices: part.indices,
        ...(part.colors ? { colors: part.colors.flatMap((v, i) => (i % 3 === 2 ? [v, 1] : [v])) } : {}),
      }).applyToMesh(mesh);
      mesh.material = materials.get(part.material)!;
    }
    const { min, max } = modelBounds(model), from = new Vector3(...min), to = new Vector3(...max);
    const radius = Vector3.Distance(from, to) / 2 / Math.sin(FOV / 2) * 0.92;
    const camera = new ArcRotateCamera('camera', 1.0, 1.2, radius, Vector3.Center(from, to), scene);
    Object.assign(camera, { fov: FOV, minZ: radius / 100, maxZ: radius * 4 });
    return { scene, camera };
  }
  const draw = (scene: Scene, { width, height }: typeof SIZE) => {
    if (canvas.width !== width || canvas.height !== height) engine.setSize(width, height);
    renderScene(scene);
  };
  return {
    async picture(model: Model, season: Season): Promise<string> {
      const { scene } = stage(model, await piecesOf(model), season);
      try {
        // Asked often: Babylon's own whenReadyAsync looks only every 100 ms.
        const until = performance.now() + READY_MS;
        while (!scene.isReady()) {
          if (performance.now() > until) throw new Error(`${model.id}: its picture is not ready to be drawn`);
          await new Promise((soon) => { setTimeout(soon, 5); });
        }
        draw(scene, SIZE);
        return canvas.toDataURL('image/jpeg', 0.85);
      } finally {
        scene.dispose();
      }
    },
    /** Shows the model turning on a canvas of the page; gives what ends it. */
    turning(model: Model, on: HTMLCanvasElement, season: Season): () => void {
      const out = on.getContext('2d')!;
      Object.assign(on, LARGE);
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let end: (() => void) | undefined, last: number | undefined, ended = false, staged: ReturnType<typeof stage> | undefined;
      const next = (now: number) => {
        const { scene, camera } = staged!;
        if (!scene.isReady()) return;
        // Shown at once; then it stands still while small pictures are to be drawn, which are wanted sooner.
        if (last !== undefined && (still || drawing)) { last = now; return; }
        camera.alpha += last === undefined ? 0 : TURN * Math.min(now - last, 100) / 1000;
        last = now;
        // Drawn and copied at once, so the small pictures can use the same engine in between.
        draw(scene, LARGE);
        out.drawImage(canvas, 0, 0);
      };
      piecesOf(model).then((pieces) => {
        if (ended) return;
        staged = stage(model, pieces, season);
        end = eachFrame(next);
      }).catch(console.error);
      return () => { ended = true; end?.(); staged?.scene.dispose(); };
    },
  };
}

let made: ReturnType<typeof studio> | undefined;
const theStudio = () => (made ??= studio());
/** By model, then season: one for all but forest trees. */
const pictures = new WeakMap<Model, Map<Season, Promise<string>>>();
/** What waits to be drawn. The last asked for goes first: it is what is in sight now. */
const toDraw: (() => Promise<void>)[] = [];
let drawing = false;

/** A model's picture as an address for an img; one is drawn at a time, so the page stays responsive. */
export function pictureOf(model: Model, wanted: Season): Promise<string> {
  const season = hasSeasons(model) ? wanted : 'summer';
  let its = pictures.get(model);
  if (!its) pictures.set(model, its = new Map());
  let picture = its.get(season);
  if (!picture) {
    picture = new Promise((resolve, reject) => {
      toDraw.push(async () => {
        try { resolve(await theStudio().picture(model, season)); } catch (e) { reject(e); }
      });
    });
    its.set(season, picture);
    if (!drawing) drawAll().catch(console.error);
  }
  return picture;
}
async function drawAll() {
  drawing = true;
  // After this moment's cards have all asked.
  await Promise.resolve();
  for (let next = toDraw.pop(); next; next = toDraw.pop()) await next();
  drawing = false;
}

/** Shows a model large and turning on a canvas, until the function it gives is called. */
export const showTurning = (model: Model, on: HTMLCanvasElement, season: Season) => theStudio().turning(model, on, season);
