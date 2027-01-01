// The benchmark: the same scenes each time, so two runs can be compared (docs/PERFORMANCE.md).
// In dev and bench builds only, opened with ?bench= (&preset=, &aircraft=):
// - run: every scene by itself, telling the page round it (benchRunner.ts), which shows the
//   progress and sends the report to the computer;
// - manual: nothing starts; e2e/bench.ts calls globalThis.__bench.
// Cameras are placed by the sun: shadows fall towards a camera that looks into it, and hide
// behind what casts them when it is at the camera's back, so both are here.
import { reportAsyncError } from '../platform/errors';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import type { InternalTexture } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { browserSummary } from '../platform/telemetry';
import { isPacked, photosPacking } from '../render/packPhoto';
import { countBuffers, type Renderer, type View } from '../render/scene';
import { buildsWaiting } from '../render/buildQueue';
import { slicesUnderWay } from '../render/slices';
import { tilesOnTheWay } from '../render/worldFiles';
import type { enterVr as enterHeadset } from '../render/xr';
import { benchAircraft, benchPreset } from './benchProfile';
import { mapOfScenes, scenesOf, type Scene } from './benchScenes';
import { SETTLE_MS, type Where } from './benchStuck';

const params = new URLSearchParams(location.search);
const SCENES = scenesOf(params.get('map'));
const FRAMES = 240, VR_FRAMES = 720; // in VR 10 s, as the headset says how it went once a second
const MAX_SECONDS = 15; // a scene on a slow device ends here
/** A frame this long is the device asleep or away, not the game: the scene is done again. */
const ASLEEP_MS = 5000;
const TRIES = 3;

/** What a scene is made of, by the materials' names: each is hidden in turn to see what it costs. */
const LAYERS: Record<string, RegExp> = {
  trees: /^(tree|worldTree)/,
  buildings: /^(tinted|roof|window|building|hangar|worldBuilding)/,
  ground: /^(ground|grass|worldGround|worldImg)/,
  airliners: /^parkedAirliners/,
};

/** The game's VR (app/useVrSession.ts). */
interface BenchVr {
  start(): Promise<void>;
  drop(): Promise<void>;
  get(): Awaited<ReturnType<typeof enterHeadset>> | null;
}

/** What the headset's own log says of a scene (e2e/vr.ts): the median of its seconds. */
export interface Headset {
  /** Frames shown a second, of so many, and those a second that came too late, so the one before was shown again. */
  fps: number; target: number; stale: number;
  /** The GPU's time for a frame, ms, at the clock it chose, MHz: compare both. */
  app: number; gpuMHz: number;
  /** How busy both are, %, and the headset's temperature, °C. */
  gpu: number; cpu: number; hot: number;
}

/** What to measure besides the frame rate. */
export interface RunOptions {
  /** What a frame costs without waiting for the screen (work). */
  work?: boolean;
  /** And what each layer of it costs. */
  layers?: boolean;
  /** Keeps every frame's times, and what was made during the long ones. */
  details?: boolean;
  /** Desktop comparisons must reach the same point on the flight path. VR always does. */
  completePath?: boolean;
}

/**
 * ms a frame, the script and the GPU one after the other, drawn again and again without waiting
 * for the screen: says what is to spare where the frame rate is at the screen's cap, and which
 * of the two is slow. It is more than a frame takes, as in play both work at once.
 */
export interface Work {
  all: number;
  /** Of it, the script handing the frame over. */
  script: number;
  /** All, drawn at an eighth of the width and height: script and geometry, nearly no pixels. */
  fewPixels: number;
}

/** A frame that took much longer than the usual one of its scene, and what was made in it. */
interface LongFrame { frame: number; ms: number; cpu: number; shaders: number; meshes: number; textures: number; heapMB?: number; names?: string[] }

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
  /** The scenery's shadow maps drawn anew, each part of one counted: none where the camera stands still, though the kept maps show. */
  shadowDraws: number;
  /** The aircraft's own shadow map: every frame in which it shows. */
  aircraftShadowDraws: number;
  /** Draw calls in all of those. */
  shadowCalls: number;
  /** Calculated from sizes and formats, MB. */
  textures: number;
  /** Vertex and index buffers in the GPU (scene.ts). */
  buffers: number;
  /** New objects for the garbage collector, KB a frame (Chromium only). */
  garbage?: number;
  /** In VR: when it was measured, from and to, ms by the device's clock; and what the headset says of it. */
  measured?: [number, number]; headset?: Headset;
  /** Pixels drawn: a browser's bars come and go. In VR, one eye's. */
  width: number; height: number;
  /** Seconds since the page was opened, and whether loading had ended before it was measured. */
  at: number; settled: boolean;
  /** What was still loading or being built, where it had not. */
  lacked?: string[];
  /** Times it was started over, as the device slept or showed something else. */
  interrupted: number;
  work?: Work;
  /** ms a frame less without each layer; null: lost in the device's own ups and downs. */
  layers?: Record<string, number | null>;
  /** Every frame, ms. */
  times?: { interval: number[]; cpu: number[] };
  long?: LongFrame[];
}

export interface BenchReport {
  kind: 'bench'; version: string; preset: string; aircraft: string; browser: string; gpu: string;
  /** Asked with ?map=: another map's scenes, or the home field with the scenery around it streamed. */
  map?: string;
  width: number; height: number; scenes: Record<string, BenchResult>;
  /** Until the game was up, and until the first scene was whole, ms since the page was opened. */
  started: number; loaded: number;
  device: ReturnType<typeof deviceDetails>;
  loading: ReturnType<typeof loadingDetails>;
  /** The first scene's work again at the end: more than at first, and the device slowed as it got hot. */
  again?: Work;
  errors: string[];
}

/** What the page round the benchmark is told (benchRunner.ts). */
export type BenchMessage =
  | { bench: 'scene'; name: string; index: number; of: number }
  | { bench: 'measuring' }
  | { bench: 'done'; report: BenchReport }
  | { bench: 'failed'; error: string };

const round = (v: number, digits = 1) => Number(v.toFixed(digits));
const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
const spread = (values: number[]) => {
  const sorted = values.sort((a, b) => a - b);
  return { median: round(at(sorted, 0.5), 2), p95: round(at(sorted, 0.95), 2), max: round(at(sorted, 1), 2) };
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const heap = () => (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

/** A texture's size, bytes: a float is 4 a channel, a half 2, the rest 1 (RGB is kept as RGBA); depth 4 a pixel; a packed photo 1. */
function textureBytes(tex: InternalTexture) {
  const channels = { 0: 1, 1: 1, 2: 2, 6: 1, 7: 2 }[tex.format] ?? 4;
  const depth = tex.format >= 13 && tex.format <= 20;
  const pixel = isPacked(tex) ? 1 : depth ? 4 : channels * ({ 1: 4, 2: 2 }[tex.type] ?? 1);
  const layers = (tex.isCube ? 6 : 1) * Math.max(1, tex.depth || 1);
  return tex.width * tex.height * pixel * layers * (tex.generateMipMaps ? 4 / 3 : 1);
}

/** For the developers' own computer only (sendPerf): never part of telemetry. */
function deviceDetails(engine: Engine) {
  const caps = engine.getCaps(), gl = engine._gl;
  return {
    userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency,
    memory: (navigator as { deviceMemory?: number }).deviceMemory,
    screen: [screen.width, screen.height], pixelRatio: devicePixelRatio, window: [innerWidth, innerHeight],
    orientation: innerWidth > innerHeight ? 'landscape' : 'portrait', fullscreen: !!(parent.document.fullscreenElement ?? document.fullscreenElement),
    antialias: gl.getContextAttributes()?.antialias, samples: gl.getParameter(gl.SAMPLES) as number,
    maxTexture: caps.maxTextureSize, timerQuery: !!caps.timerQuery,
    compressed: { astc: !!caps.astc, etc2: !!caps.etc2, s3tc: !!caps.s3tc, bptc: !!caps.bptc },
    extensions: gl.getSupportedExtensions(),
  };
}

/** What was fetched until now: how much, and the slowest. */
function loadingDetails() {
  const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  return {
    files: files.length, mb: round(files.reduce((sum, f) => sum + f.encodedBodySize, 0) / 2 ** 20),
    until: Math.round(Math.max(0, ...files.map((f) => f.responseEnd))),
    slowest: [...files].sort((a, b) => b.duration - a.duration).slice(0, 15).map((f) => ({
      name: f.name.replace(location.origin, ''), from: Math.round(f.startTime), ms: Math.round(f.duration), kb: Math.round(f.encodedBodySize / 1024),
    })),
  };
}

export function createBench(getRenderer: () => Renderer, setView: (view: View) => void, vr: BenchVr) {
  let { scene } = getRenderer(), engine = scene.getEngine() as Engine;
  const started = Math.round(performance.now());
  let loaded = 0, loading: ReturnType<typeof loadingDetails> | undefined, shaders = 0;
  // For where(): what it is at, and whether frames come.
  let doing = 'starting', doingSince = performance.now(), drawn = 0, drawnAt = doingSince;
  const stage = (what: string) => { doing = what; doingSince = performance.now(); };
  const countWithin = () => {
    engine.onAfterShaderCompilationObservable.add(() => { shaders++; });
    engine.onEndFrameObservable.add(() => { drawn++; drawnAt = performance.now(); });
  };
  countWithin();
  const errors: string[] = [];
  addEventListener('error', (e) => errors.push(String(e.message)));
  addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  const onContextLost = (then: () => void) => document.addEventListener('webglcontextlost', then, true);
  onContextLost(() => errors.push('WebGL context lost'));
  let hidden = document.hidden; // since it was last set to false
  document.addEventListener('visibilitychange', () => { hidden ||= document.hidden; });

  const frames = (n: number, move?: () => void) => new Promise<void>((done) => {
    const seen = engine.onEndFrameObservable.add(() => {
      move?.();
      if (--n > 0) return;
      engine.onEndFrameObservable.remove(seen);
      done();
    });
  });

  /** What is still loading or being built for what the camera sees. */
  const lacking = () => Object.entries({ tiles: tilesOnTheWay(), builds: buildsWaiting(), slices: slicesUnderWay() }).filter(([, n]) => n).map(([what, n]) => `${n} ${what}`)
    .concat(photosPacking(scene) ? 'photos being packed' : [], scene.isReady() ? [] : 'scene not ready');

  /** Waits until there is no such thing; false: it gave up. */
  async function settle(quiet = 1500, limit = SETTLE_MS) {
    const end = performance.now() + limit;
    const state = () => `${scene.meshes.length}/${engine.getLoadedTexturesCache().length}/${scene.isReady()}`;
    let last = state(), since = performance.now();
    while (performance.now() < end) {
      await sleep(100);
      const now = state();
      if (now !== last || lacking().length) since = performance.now();
      else if (performance.now() - since > quiet) return true;
      last = now;
    }
    return false;
  }

  /** Waits until the page is on screen. */
  const onScreen = async () => { while (document.hidden) await sleep(250); };

  function look(eye: Vector3, target: Vector3, fov = 45.8) {
    const camera = scene.getCameraByName('previewCam') as ArcRotateCamera; // setFreeCamera's
    camera.fov = fov * Math.PI / 180;
    camera.setTarget(target);
    camera.setPosition(eye);
  }

  /** The head level, at the camera's place and looking ahead, however the headset lies. */
  function holdLevel() {
    const camera = vr.get()?.camera;
    camera?.position.setAll(0);
    camera?.rotationQuaternion.set(0, 0, 0, 1);
  }

  /** Into immersive VR, as with the game's button: the browser asks that the call counts as a press (e2e/vr.ts). */
  async function enterVr() {
    await vr.start();
    if (!vr.get()) throw new Error('The headset did not start VR: is it asking something? See its screen (docs/TOOLS.md, "Devices")');
    await sleep(2000); // it settles where the head is
    holdLevel();
  }

  /** The pixels drawn; in VR one eye's, where the canvas says nothing. */
  function pixels() {
    const state = vr.get()?.session.renderState as { layers?: { textureWidth: number; textureHeight: number }[]; baseLayer?: XRWebGLLayer } | undefined;
    const layer = state?.layers?.[0], both = state?.baseLayer;
    if (layer) return { width: layer.textureWidth, height: layer.textureHeight };
    if (both) return { width: both.framebufferWidth / 2, height: both.framebufferHeight };
    const { width, height } = getRenderer().info();
    return { width, height };
  }

  /** Puts the camera where the scene starts; returns what moves it, if it moves. */
  async function place(what: Scene) {
    const renderer = getRenderer();
    if (renderer.scene !== scene) { // built anew after a lost context
      ({ scene } = renderer);
      engine = scene.getEngine() as Engine;
      countWithin();
    }
    holdLevel();
    if ('view' in what) {
      renderer.setFreeCamera(false);
      setView(what.view);
      return undefined;
    }
    // No radio screen: as it goes, it puts the game's camera back, so it goes first.
    setView(vr.get() ? 'ground' : 'chase'); // VR has no chase view, nor the radio's screen
    await frames(3);
    if ('behind' in what) {
      renderer.setFreeCamera(false); // the chase view's camera is behind the aircraft
      await frames(3);
      const chase = scene.activeCamera!, from = chase.globalPosition.clone(), ahead = chase.getForwardRay().direction;
      ahead.y = 0;
      ahead.normalize();
      renderer.setFreeCamera(true);
      look(from.subtract(ahead.scale(what.behind)).addInPlaceFromFloats(0, what.above, 0), from.add(ahead.scale(what.behind)));
      return undefined;
    }
    renderer.setFreeCamera(true);
    if ('eye' in what) {
      look(new Vector3(...what.eye), new Vector3(...what.look), what.fov);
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

  const pixel = new Uint8Array(4);
  /** Draws the scene for about this long, ms, waiting for the GPU after each frame; ms a frame. */
  function draw(ms = 600) {
    const gl = engine._gl;
    let script = 0, n = 0;
    const once = () => {
      const from = performance.now();
      engine.beginFrame();
      scene.render();
      engine.endFrame();
      script += performance.now() - from;
      engine.restoreDefaultFramebuffer();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until it is drawn
    };
    once(); // what the change before it costs once
    script = 0;
    const from = performance.now();
    do { once(); n++; } while (performance.now() - from < ms);
    // A mean, not a median: some browsers' clocks have whole milliseconds only.
    return { all: round((performance.now() - from) / n, 2), script: round(script / n, 2) };
  }

  /** Between the game's own frames, so nothing it does each frame undoes the changes. */
  function measureWork(): Work {
    const { all, script } = draw(), level = engine.getHardwareScalingLevel();
    engine.setHardwareScalingLevel(level * 8);
    const fewPixels = draw(300).all;
    engine.setHardwareScalingLevel(level);
    return { all, script, fewPixels };
  }

  /**
   * Each layer against the whole scene just before and just after it: phones change their
   * clocks with the load, so a whole measured earlier says little.
   */
  function measureLayers() {
    const out: Record<string, number | null> = {};
    let before = draw(400).all;
    for (const [layer, names] of Object.entries(LAYERS)) {
      const meshes = scene.meshes.filter((mesh) => mesh.isVisible && mesh.material && names.test(mesh.material.name));
      for (const mesh of meshes) mesh.isVisible = false;
      const without = draw(400).all;
      for (const mesh of meshes) mesh.isVisible = true;
      const after = draw(400).all, less = (before + after) / 2 - without;
      out[layer] = Math.abs(less) > Math.abs(before - after) && less > 0 ? round(less, 2) : null;
      before = after;
    }
    return out;
  }

  /** With its work and layers (e2e/bench.ts). */
  const runWhole = (name: string, details = false) => run(name, { work: true, layers: true, completePath: true, details });

  /** Measures a scene; starts over if the device slept or the page was away meanwhile. */
  async function run(name: string, options: RunOptions = {}): Promise<BenchResult> {
    for (let tries = 0; ; tries++) {
      stage(`${name}: waiting to be on screen`);
      await onScreen();
      hidden = false;
      const result = await measure(name, options);
      result.interrupted = tries;
      if (tries === TRIES || !(hidden || result.interval.max > ASLEEP_MS)) return result;
    }
  }

  async function measure(name: string, options: RunOptions): Promise<BenchResult> {
    stage(`${name}: placing the camera`);
    const path = await place(SCENES[name]);
    stage(`${name}: loading`);
    const settled = await settle(), lacked = settled ? undefined : lacking();
    loaded ||= Math.round(performance.now());
    loading ??= loadingDetails();
    stage(`${name}: measuring its work`);
    onMeasure(); // said before too: the page round it then hears of it between two long waits
    const since = Math.round(performance.now() / 1000), work = options.work ? measureWork() : undefined;
    const layers = work && options.layers ? measureLayers() : undefined;
    stage(`${name}: loading again`);
    if (work) await settle(); // drawn that small, more of the ground is far enough for its coarser versions, and they are made
    stage(`${name}: measuring frames`);
    onMeasure();
    await frames(5); // past the frame that waited for the work
    const intervals: number[] = [], cpu: number[] = [], sim: number[] = [], scenery: number[] = [];
    const culling: number[] = [], draws: number[] = [], triangles: number[] = [], gpu: number[] = [];
    let garbage = 0, used = heap(), frame = 0;
    // Babylon also says a map was rendered after only asking whether it could be, before the frame.
    let drawing = false;
    const shadows = { scenery: 0, aircraft: 0, calls: 0 }, watched = new Map<RenderTargetTexture, () => void>();
    const callsNow = () => engine._drawCalls.current;
    const watch = (map: RenderTargetTexture, whose: 'scenery' | 'aircraft') => {
      if (watched.has(map)) return;
      let calls = 0;
      const before = map.onBeforeRenderObservable.add(() => { calls = callsNow(); });
      const after = map.onAfterRenderObservable.add(() => {
        if (!drawing) return;
        shadows[whose]++;
        shadows.calls += callsNow() - calls;
      });
      watched.set(map, () => { map.onBeforeRenderObservable.remove(before); map.onAfterRenderObservable.remove(after); });
    };
    const begin = scene.onBeforeRenderTargetsRenderObservable.add(() => {
      drawing = true;
      // Looked for each frame: one drawn in parts has a second map, made when it is first needed. Not by their lights, which
      // are not among the scene's (sceneryShade.ts).
      for (const map of scene.customRenderTargets) if (map.name.startsWith('sceneryShade')) watch(map, 'scenery');
      const own = scene.getLightByName('sun')?.getShadowGenerator()?.getShadowMap();
      if (own) watch(own, 'aircraft');
    });
    const end = scene.onAfterRenderTargetsRenderObservable.add(() => { drawing = false; });
    // Babylon's counter retains only the last camera (just the radio display in ground).
    let evaluationStart = 0, evaluationMs = 0;
    const evaluating = scene.onBeforeActiveMeshesEvaluationObservable.add(() => { evaluationStart = performance.now(); });
    const evaluated = scene.onAfterActiveMeshesEvaluationObservable.add(() => { evaluationMs += performance.now() - evaluationStart; });
    const long: LongFrame[] = [];
    const made = () => ({ shaders, meshes: scene.meshes.length, textures: engine.getLoadedTexturesCache().length });
    // By name: the meshes added, and those drawn with a shader for the first time.
    const known = new WeakSet();
    const newlyShaded = () => scene.meshes.flatMap(({ name, subMeshes }) => (subMeshes ?? []).flatMap(({ effect }) => {
      if (!effect || known.has(effect)) return [];
      known.add(effect);
      return [`shader of ${name}`];
    }));
    if (options.details) newlyShaded();
    let before = made();
    const from = performance.now(), clock = Date.now();
    let last = from;
    await new Promise<void>((done) => {
      const seen = engine.onEndFrameObservable.add(() => {
        const now = performance.now(), cost = getRenderer().cost();
        intervals.push(now - last);
        last = now;
        cpu.push(cost.cpu);
        sim.push(cost.sim);
        scenery.push(cost.scenery);
        culling.push(evaluationMs);
        evaluationMs = 0;
        draws.push(cost.draws);
        triangles.push(cost.triangles / 1000);
        const gpuTime = engine.getGPUFrameTimeCounter().current / 1e6;
        if (cost.gpu && gpuTime > 0) gpu.push(gpuTime);
        const uses = heap();
        if (uses !== undefined && used !== undefined) garbage += Math.max(0, uses - used);
        const now2 = made(), ms = intervals.at(-1)!;
        const names = options.details && now2.shaders > before.shaders ? newlyShaded() : [];
        if (now2.meshes > before.meshes) names.push(...scene.meshes.slice(before.meshes - now2.meshes).map(({ name }) => name));
        if (options.details && ms > 25) {
          long.push({
            frame: cpu.length, ms: round(ms), cpu: round(cost.cpu), shaders: now2.shaders - before.shaders,
            meshes: now2.meshes - before.meshes, textures: now2.textures - before.textures,
            ...(names.length && { names: names.slice(0, 6) }),
            ...(uses === undefined || used === undefined ? {} : { heapMB: round((uses - used) / 2 ** 20, 2) }),
          });
        }
        before = now2;
        used = uses;
        path?.move(++frame);
        const timedOut = !(path && (options.completePath || vr.get())) && now - from >= MAX_SECONDS * 1000;
        if (cpu.length < (path?.frames ?? (vr.get() ? VR_FRAMES : FRAMES)) && !timedOut) return;
        engine.onEndFrameObservable.remove(seen);
        done();
      });
    });
    scene.onBeforeActiveMeshesEvaluationObservable.remove(evaluating);
    scene.onAfterActiveMeshesEvaluationObservable.remove(evaluated);
    scene.onBeforeRenderTargetsRenderObservable.remove(begin);
    scene.onAfterRenderTargetsRenderObservable.remove(end);
    for (const stop of watched.values()) stop();
    const seconds = (last - from) / 1000, count = cpu.length;
    const calls = spread(draws), { width, height } = pixels();
    const usual = at([...intervals].sort((a, b) => a - b), 0.5);
    const times = { interval: intervals.map((v) => round(v)), cpu: cpu.map((v) => round(v)) }; // before spread sorts them
    return {
      frames: count, fps: round(count / seconds), interval: spread(intervals), cpu: spread(cpu),
      sim: spread(sim).median, scenery: spread(scenery).median, culling: spread(culling).median,
      ...(gpu.length ? { gpu: spread(gpu).median } : {}),
      draws: calls.median, maxDraws: calls.max, triangles: round(spread(triangles).median),
      shadowDraws: shadows.scenery, aircraftShadowDraws: shadows.aircraft, shadowCalls: shadows.calls,
      textures: round(engine.getLoadedTexturesCache().reduce((sum, tex) => sum + textureBytes(tex), 0) / 2 ** 20),
      buffers: countBuffers(scene),
      ...(used === undefined ? {} : { garbage: round(garbage / count / 1024) }),
      ...(vr.get() && { measured: [clock, Date.now()] as [number, number] }),
      width, height, at: since, settled, ...(lacked && { lacked }), interrupted: 0,
      ...(work && { work }), ...(layers && { layers }),
      ...(options.details && { times, long: long.filter((f) => f.ms > usual * 1.8).sort((a, b) => b.ms - a.ms).slice(0, 15) }),
    };
  }

  // Keep placement and loading outside the CPU and allocation sampling windows.
  let shownPath: Awaited<ReturnType<typeof place>>;
  async function follow() {
    const path = shownPath;
    if (!path) throw new Error('No path to follow');
    let frame = 0;
    await frames(path.frames, () => path.move(++frame));
    return frame;
  }

  /** Shows a scene, of the list or any other, and waits until it is whole (e2e/shot.ts, e2e/prof.ts). */
  async function show(what: string | Scene) {
    shownPath = await place(typeof what === 'string' ? SCENES[what] : what);
    await settle();
    return !!shownPath;
  }

  const report = (scenes: Record<string, BenchResult>, again?: Work): BenchReport => ({
    kind: 'bench', version: __APP_VERSION__, preset: benchPreset, aircraft: benchAircraft,
    browser: browserSummary(), ...getRenderer().info(), ...pixels(), started, loaded, scenes,
    device: deviceDetails(engine), loading: loading ?? loadingDetails(), ...(again && { again }), errors,
    ...(params.has('map') && { map: params.get('map')! }),
  });

  let onMeasure = () => {};
  /** Every scene, or those in ?scenes=, with ?layers= what each layer costs too: for a phone or a headset. */
  async function runAll() {
    const tell = (message: BenchMessage) => parent.postMessage(message, location.origin);
    try {
      const names = params.get('scenes')?.split(',') ?? Object.keys(SCENES), scenes: Record<string, BenchResult> = {};
      mapOfScenes(names, params.get('map') ?? undefined); // says which is not on this map
      onMeasure = () => tell({ bench: 'measuring' });
      onContextLost(() => tell({ bench: 'failed', error: 'WebGL context lost' }));
      for (const [index, name] of names.entries()) {
        tell({ bench: 'scene', name, index, of: names.length });
        scenes[name] = await run(name, { work: true, layers: params.has('layers'), details: true });
      }
      stage(`${names[0]} again, for its work at the end`);
      await place(SCENES[names[0]]);
      await settle();
      tell({ bench: 'done', report: report(scenes, measureWork()) });
    } catch (err) {
      tell({ bench: 'failed', error: err instanceof Error ? err.stack ?? err.message : String(err) });
    }
  }

  /** What it is at: asked by the page round it once it hears nothing (benchRunner.ts). */
  function where(): Where {
    const ago = (time: number) => round((performance.now() - time) / 1000);
    const unready = scene.isReady() ? [] : scene.meshes.filter((mesh) => mesh.isEnabled() && mesh.subMeshes && !mesh.isReady(true)).map((mesh) => mesh.name);
    return {
      doing: document.hidden ? `${doing} (the page is hidden)` : doing, seconds: ago(doingSince), frames: drawn, sinceFrame: ago(drawnAt), errors,
      lacks: [...lacking(), ...(unready.length ? [`${unready.length} meshes not ready (${[...new Set(unready)].slice(0, 5).join(', ')})`] : [])],
    };
  }

  return {
    where, names: Object.keys(SCENES), run, runWhole, profileFrames: (name: string) => runWhole(name, true),
    show, follow, report, runAll, enterVr, leaveVr: () => vr.drop(), scene: () => getRenderer().scene,
  };
}

/** Starts it once the flight has loaded: by itself, or (bench=manual) left to e2e/bench.ts. */
export function startBench(getRenderer: () => Renderer, setView: (view: View) => void, vr: BenchVr) {
  const bench = createBench(getRenderer, setView, vr);
  (globalThis as { __bench?: typeof bench }).__bench = bench;
  if (params.get('bench') !== 'manual') bench.runAll().catch(reportAsyncError);
}
