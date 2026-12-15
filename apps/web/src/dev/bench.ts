// The benchmark: the same scenes each time, so two runs can be compared (docs/PERFORMANCE.md).
// In dev and bench builds only, opened with ?bench=1 (&preset=, &aircraft=):
// - on a device it runs every scene by itself, shows a table and sends it to the dev server,
//   which keeps it in apps/web/.perf (?bench=all: on Low, Medium and High, one after another);
// - with ?bench=manual nothing starts: e2e/bench.ts calls globalThis.__bench.
// Cameras are placed by the sun: shadows fall towards a camera that looks into it, and hide
// behind what casts them when it is at the camera's back, so both are here.
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { InternalTexture } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { GRAPHICS_PRESETS } from '@f-light/core/settings';
import { t } from '../i18n';
import { browserSummary } from '../platform/telemetry';
import type { Renderer, View } from '../render/scene';
import { benchAircraft, benchPreset } from './benchProfile';
import { sendPerf } from './sendPerf';

/** Looking at a spot on the map from away metres off and up above it; sun: where the sun is. */
interface Still { at: [number, number]; away: number; up: number; sun: 'ahead' | 'behind' | 'left' | 'right' }
/** The camera moves from one place to another by the same step each frame, looking ahead and down. */
interface Flight { from: [number, number]; to: [number, number]; up: number; frames: number }
/** The camera at a place, looking at another: x, y (up), z. */
interface Look { eye: [number, number, number]; look: [number, number, number] }
type Scene = { view: View } | Still | Flight | Look;

// Marshfield's densest spots, counted within 80 m: 54 houses; 240 trees; 24 houses and 90 trees.
const HOUSES: [number, number] = [950, 700];
const WOODS: [number, number] = [700, -250];
const HOUSES_IN_WOODS: [number, number] = [-75, 925];
const SCENES: Record<string, Scene> = {
  chase: { view: 'chase' },
  ground: { view: 'ground' }, // with the radio's screen: two cameras
  cockpit: { view: 'cockpit' },
  houses: { at: HOUSES, away: 60, up: 35, sun: 'ahead' },
  housesInWoods: { at: HOUSES_IN_WOODS, away: 60, up: 40, sun: 'ahead' },
  sunBehind: { at: HOUSES_IN_WOODS, away: 60, up: 40, sun: 'behind' },
  woods: { at: WOODS, away: 70, up: 30, sun: 'left' },
  overview: { at: [0, 600], away: 500, up: 350, sun: 'ahead' },
  flight: { from: [-75, -200], to: [-75, 1200], up: 40, frames: 700 },
};
const params = new URLSearchParams(location.search);
const FRAMES = 240;
const MAX_SECONDS = 30; // a scene on a slow device ends here

export interface BenchResult {
  frames: number;
  /** Frames a second, and the time between frames, ms. */
  fps: number; interval: { median: number; p95: number; max: number };
  /** Script, ms: whole frames; and the median of its parts. */
  cpu: { median: number; p95: number; max: number };
  sim: number; scenery: number; culling: number;
  gpu?: number;
  /** Draw calls and thousands of triangles: median, and the most in a frame. */
  draws: number; maxDraws: number; triangles: number;
  /** Scenery shadow maps drawn anew. */
  shadowDraws: number;
  /** Calculated from sizes and formats, MB. */
  textures: number;
  /** New objects for the garbage collector, KB a frame (Chromium only). */
  garbage?: number;
}

export interface BenchReport {
  kind: 'bench'; version: string; preset: string; aircraft: string; browser: string; gpu: string;
  width: number; height: number; loaded: number; scenes: Record<string, BenchResult>;
}

const round = (v: number, digits = 1) => Number(v.toFixed(digits));
const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
const spread = (values: number[]) => {
  const sorted = values.sort((a, b) => a - b);
  return { median: round(at(sorted, 0.5), 2), p95: round(at(sorted, 0.95), 2), max: round(at(sorted, 1), 2) };
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const heap = () => (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

/** A texture's size, bytes: a float is 4 a channel, a half 2, the rest 1 (RGB is kept as RGBA); depth 4 a pixel. */
function textureBytes(tex: InternalTexture) {
  const channels = { 0: 1, 1: 1, 2: 2, 6: 1, 7: 2 }[tex.format] ?? 4;
  const depth = tex.format >= 13 && tex.format <= 20;
  const pixel = depth ? 4 : channels * ({ 1: 4, 2: 2 }[tex.type] ?? 1);
  const layers = (tex.isCube ? 6 : 1) * Math.max(1, tex.depth || 1);
  return tex.width * tex.height * pixel * layers * (tex.generateMipMaps ? 4 / 3 : 1);
}

export function createBench(getRenderer: () => Renderer, setView: (view: View) => void) {
  const { scene } = getRenderer();
  const engine = scene.getEngine();
  const counters = new SceneInstrumentation(scene);
  counters.captureActiveMeshesEvaluationTime = true;
  let loaded = 0;

  const frames = (n: number) => new Promise<void>((done) => {
    const seen = engine.onEndFrameObservable.add(() => {
      if (--n > 0) return;
      engine.onEndFrameObservable.remove(seen);
      done();
    });
  });

  /** Waits until nothing more is loading or being built for what the camera sees. */
  async function settle(quiet = 1500, limit = 40_000) {
    const end = performance.now() + limit;
    const state = () => `${scene.meshes.length}/${engine.getLoadedTexturesCache().length}/${scene.isReady()}`;
    let last = state(), since = performance.now();
    while (performance.now() < end) {
      await sleep(100);
      const now = state();
      if (now !== last || !scene.isReady()) since = performance.now();
      else if (performance.now() - since > quiet) return;
      last = now;
    }
  }

  function look(eye: Vector3, target: Vector3) {
    const camera = scene.getCameraByName('previewCam') as ArcRotateCamera; // setFreeCamera's
    camera.setTarget(target);
    camera.setPosition(eye);
  }

  /** Puts the camera where the scene starts; returns what moves it, if it moves. */
  async function place(what: Scene) {
    const renderer = getRenderer();
    if ('view' in what) {
      renderer.setFreeCamera(false);
      setView(what.view);
      return undefined;
    }
    // No radio screen: as it goes, it puts the game's camera back, so it goes first.
    setView('chase');
    await frames(3);
    renderer.setFreeCamera(true);
    if ('eye' in what) {
      look(new Vector3(...what.eye), new Vector3(...what.look));
      return undefined;
    }
    if ('from' in what) {
      const { from, to, up, frames: length } = what;
      const dx = to[0] - from[0], dz = to[1] - from[1], metres = Math.hypot(dx, dz);
      const move = (frame: number) => {
        const s = Math.min(1, frame / length), x = from[0] + dx * s, z = from[1] + dz * s;
        look(new Vector3(x, up, z), new Vector3(x + dx / metres * 4 * up, 0, z + dz / metres * 4 * up));
      };
      move(0);
      return { move, frames: length };
    }
    const { direction } = scene.getLightByName('sun') as DirectionalLight;
    const level = Math.hypot(direction.x, direction.z) || 1;
    // The way the sunlight goes, along the ground; the camera stands down it, up it or beside it.
    const x = direction.x / level, z = direction.z / level;
    const [cx, cz] = { ahead: [x, z], behind: [-x, -z], left: [z, -x], right: [-z, x] }[what.sun];
    look(new Vector3(what.at[0] + cx * what.away, what.up, what.at[1] + cz * what.away), new Vector3(what.at[0], 0, what.at[1]));
    return undefined;
  }

  async function run(name: string): Promise<BenchResult> {
    const path = await place(SCENES[name]);
    await settle();
    loaded ||= Math.round(performance.now());
    const intervals: number[] = [], cpu: number[] = [], sim: number[] = [], scenery: number[] = [];
    const culling: number[] = [], draws: number[] = [], triangles: number[] = [], gpu: number[] = [];
    let shadowDraws = 0, garbage = 0, used = heap(), frame = 0;
    // Babylon also says a map was rendered after only asking whether it could be, before the frame.
    let drawing = false;
    const begin = scene.onBeforeRenderTargetsRenderObservable.add(() => { drawing = true; });
    const end = scene.onAfterRenderTargetsRenderObservable.add(() => { drawing = false; });
    const maps = scene.lights.filter((light) => light.name.startsWith('sceneryShade'))
      .flatMap((light) => light.getShadowGenerator()?.getShadowMap() ?? [])
      .map((map) => ({ map, seen: map.onAfterRenderObservable.add(() => { if (drawing) shadowDraws++; }) }));
    const started = performance.now();
    let last = started;
    await new Promise<void>((done) => {
      const seen = engine.onEndFrameObservable.add(() => {
        const now = performance.now(), cost = getRenderer().cost();
        intervals.push(now - last);
        last = now;
        cpu.push(cost.cpu);
        sim.push(cost.sim);
        scenery.push(cost.scenery);
        culling.push(counters.activeMeshesEvaluationTimeCounter.current);
        draws.push(cost.draws);
        triangles.push(cost.triangles / 1000);
        const gpuTime = engine.getGPUFrameTimeCounter().current / 1e6;
        if (cost.gpu && gpuTime > 0) gpu.push(gpuTime);
        const uses = heap();
        if (uses !== undefined && used !== undefined) garbage += Math.max(0, uses - used);
        used = uses;
        path?.move(++frame);
        if (cpu.length < (path?.frames ?? FRAMES) && now - started < MAX_SECONDS * 1000) return;
        engine.onEndFrameObservable.remove(seen);
        done();
      });
    });
    scene.onBeforeRenderTargetsRenderObservable.remove(begin);
    scene.onAfterRenderTargetsRenderObservable.remove(end);
    for (const { map, seen } of maps) map.onAfterRenderObservable.remove(seen);
    const seconds = (last - started) / 1000, count = cpu.length;
    const calls = spread(draws);
    return {
      frames: count, fps: round(count / seconds), interval: spread(intervals), cpu: spread(cpu),
      sim: spread(sim).median, scenery: spread(scenery).median, culling: spread(culling).median,
      ...(gpu.length ? { gpu: spread(gpu).median } : {}),
      draws: calls.median, maxDraws: calls.max, triangles: round(spread(triangles).median), shadowDraws,
      textures: round(engine.getLoadedTexturesCache().reduce((sum, tex) => sum + textureBytes(tex), 0) / 2 ** 20),
      ...(used === undefined ? {} : { garbage: round(garbage / count / 1024) }),
    };
  }

  /** Shows a scene, of the list or any other, and waits until it is whole (e2e/shot.ts, e2e/prof.ts). */
  async function show(what: string | Scene) {
    await place(typeof what === 'string' ? SCENES[what] : what);
    await settle();
  }

  const report = (scenes: Record<string, BenchResult>): BenchReport => ({
    kind: 'bench', version: __APP_VERSION__, preset: benchPreset, aircraft: benchAircraft,
    browser: browserSummary(), ...getRenderer().info(), loaded, scenes,
  });

  /** Every scene, with a table over the view: for a phone or a headset. */
  async function runAll() {
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;inset:auto 0 0 0;z-index:9999;margin:0;padding:8px;background:#000c;color:#fff;font:12px/1.5 monospace;overflow:auto;max-height:60vh';
    document.body.append(box);
    const names = Object.keys(SCENES), results: Record<string, BenchResult> = {};
    for (const [i, name] of names.entries()) {
      box.textContent = t.bench.running(`${benchPreset}, ${name}`, i + 1, names.length);
      results[name] = await run(name);
    }
    const out = report(results);
    const sent = await sendPerf(out);
    // ?bench=all: the next preset on a new page, to start each from nothing.
    const next = params.get('bench') === 'all' && GRAPHICS_PRESETS[GRAPHICS_PRESETS.indexOf(benchPreset) + 1];
    if (next) {
      params.set('preset', next);
      location.search = params.toString();
      return;
    }
    const row = (cells: (string | number)[]) => cells.map((c, i) => (i ? String(c).padStart(8) : String(c).padEnd(16))).join('');
    box.textContent = [
      `${out.preset} · ${out.width}×${out.height} · ${out.browser} · ${out.gpu}`,
      t.bench.done,
      sent ? t.bench.sent : t.bench.notSent,
      row(['', 'fps', 'p95 ms', 'max ms', 'cpu', 'gpu', 'draws', 'k tris']),
      ...Object.entries(results).map(([name, r]) => row([
        name, r.fps, r.interval.p95, r.interval.max, r.cpu.median, r.gpu ?? '-', r.draws, r.triangles,
      ])),
    ].join('\n');
  }

  return { names: Object.keys(SCENES), run, show, report, runAll, scene: () => getRenderer().scene };
}

/** Starts it once the flight has loaded: by itself, or (bench=manual) left to e2e/bench.ts. */
export function startBench(getRenderer: () => Renderer, setView: (view: View) => void) {
  const bench = createBench(getRenderer, setView);
  (globalThis as { __bench?: typeof bench }).__bench = bench;
  if (params.get('bench') !== 'manual') void bench.runAll();
}
