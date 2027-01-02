// The game's own renderer for the tests (leftBehind*.test.ts), on Babylon's engine that draws nothing, with two small maps whose
// world tiles (ground, trees, houses) are made up. Each test file that imports it has one of its own, begun before its first test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { after, before } from 'node:test';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { createFlightModel, findAircraft } from '@f-light/core/aircraft';
import { withTerrain, type FieldMap } from '@f-light/core/map';
import { PRESETS, type SceneryDetail } from '@f-light/core/settings';
import { decodeTerrain, encodeTerrain } from '@f-light/core/terrain';
import { tileGround, type TileGround, type TileShape } from '@f-light/core/tileGround';
import { TOWN_AIRFIELD } from '@f-light/core/town';
import { encodeWorldBuildings } from '@f-light/core/worldBuildings';
import { TILE_K, WORLD_PHOTO_VERSION } from '@f-light/core/worldTiles';
import { encodeWorldTrees } from '@f-light/core/worldTrees';

// As much of a page as the renderer asks for.
const PUBLIC = new URL('../public/', import.meta.url);
class Box extends EventTarget {
  width = 320; height = 180; clientWidth = 320; clientHeight = 180; style = {};
  getContext() {
    const size = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) });
    const answers: Record<string, unknown> = {
      canvas: this, createImageData: size, getImageData: (_x: number, _y: number, w: number, h: number) => size(w, h), measureText: () => ({ width: 10 }),
      createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    };
    return new Proxy(answers, { get: (all, name: string) => all[name] ?? (() => undefined) });
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
  setAttribute() {}
  remove() {}
}
/** The page's listeners still there, by what they listen to. */
const listening = new Map<string, number>();
function counted(name: string, target: EventTarget) {
  const note = (type: string, by: number) => { const key = `${name} ${type}`; listening.set(key, (listening.get(key) ?? 0) + by); };
  return {
    addEventListener: (type: string, ...rest: [EventListener]) => { note(type, 1); target.addEventListener(type, ...rest); },
    removeEventListener: (type: string, ...rest: [EventListener]) => { note(type, -1); target.removeEventListener(type, ...rest); },
  };
}
/** Babylon's loader of models asks this way. */
class Request extends EventTarget {
  readyState = 0; status = 0; responseType = ''; response: unknown; private url = '';
  open(_: string, url: string) { this.url = url; }
  async send() {
    const bytes = await readFile(new URL(this.url, PUBLIC));
    Object.assign(this, { status: 200, readyState: 4, response: this.responseType ? new Uint8Array(bytes).buffer : String(bytes) });
    for (const type of ['readystatechange', 'load', 'loadend']) this.dispatchEvent(new Event(type));
  }
  getResponseHeader() { return null; }
}
// A wait for what may never come (a model's shaders: 20 s) holds up no test.
const wait = globalThis.setTimeout;
Object.assign(globalThis, { setTimeout: (then: () => void, ms = 0) => { const timer = wait(then, ms); if (ms > 1000) timer.unref(); return timer; } });
/**
 * The clock that the game sees: a frame is 16 ms, and each look at it takes a moment, so that work done in slices of a frame has an end.
 * Not the computer's: what stays in sight for 5 s at most was gone when a busy computer took longer over the frames that the test counts.
 */
export const clock = { now: 0, look: 0.01 };
performance.now = () => clock.now += clock.look;
let next: ((now: number) => void) | undefined;
/** One frame. */
export const draw = () => next!(clock.now += 16);
Object.assign(globalThis, {
  window: globalThis, self: globalThis, ...counted('window', new EventTarget()), devicePixelRatio: 1, innerWidth: 320, innerHeight: 180,
  location: new URL('http://localhost/'), localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { ...counted('document', new EventTarget()), createElement: () => new Box(), documentElement: new Box(), body: new Box(), hidden: false },
  HTMLCanvasElement: Box, XMLHttpRequest: Request, WebGL2RenderingContext: {}, requestAnimationFrame: (then: typeof next) => { next = then; return 1; }, cancelAnimationFrame() {}, reportError(error: unknown) { throw error; },
  fetch: async (url: string) => new Response(await readFile(new URL(url, PUBLIC))),
});

// Babylon's own NullEngine in the place of its WebGL one, and the world's tiles from here.
const module = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const NULL_ENGINE = import.meta.resolve('@babylonjs/core/Engines/nullEngine.js');
registerHooks({
  resolve: (id, context, next) => {
    const from = context.parentURL ?? '';
    if (id === '@babylonjs/core/Engines/engine' && from.endsWith('/render/scene.ts')) {
      // What the game asks of WebGL itself (texture arrays) goes nowhere.
      return module(`import { NullEngine } from '${NULL_ENGINE}';
        export class Engine extends NullEngine {
          constructor() {
            super({ renderWidth: 320, renderHeight: 180, textureSize: 256 });
            this._gl = new Proxy({ fenceSync: undefined, getExtension: () => null }, { get: (gl, name) => name in gl ? gl[name] : gl[name] = /^[A-Z_0-9]+$/.test(name) ? 1 : () => ({}) });
          }
          getGlInfo() { return { renderer: 'none' }; }
          updateDynamicTexture(texture) { texture.isReady = true; }
          // It keeps no count of what it gives back.
          buffers = 0;
          createVertexBuffer(...data) { this.buffers++; return super.createVertexBuffer(...data); }
          createDynamicVertexBuffer(...data) { this.buffers++; return super.createDynamicVertexBuffer(...data); }
          createIndexBuffer(...data) { this.buffers++; return super.createIndexBuffer(...data); }
          _deleteBuffer() { this.buffers--; }
          _releaseTexture(texture) { const made = this.getLoadedTexturesCache(), at = made.indexOf(texture); if (at >= 0) made.splice(at, 1); }
        }`);
    }
    if (from.includes('/src/render/') && id === './worldFiles') {
      return module(`export const tilesOnTheWay = () => 0, tilesAwaited = () => false, fetchSkyline = async () => undefined, fetchOwnTile = async () => undefined, fetchPhoto = async (name) => globalThis.photoOf(name), fetchRemoteTile = async () => undefined,
        fetchTileFile = async (layer, name, version) => globalThis.tileOf(layer, name, version), groundUnder = () => true, pavingOf = () => [], onPaving = () => false, later = () => ({ at: Infinity, gone: 0 }), isDue = () => false, whileWaiting = (coming) => coming;`);
    }
    if (from.endsWith('/render/groundMaker.ts') && id === '@f-light/core/tileGround') return module('export const tileGround = globalThis.groundOf;');
    if (from.includes('/src/') && id.endsWith('/platform/errors')) return module('export const reportAsyncError = (e) => { throw e; }, reportMissing = (what, e) => { throw new Error(what, { cause: e }); };');
    if (from.includes('/src/') && id.endsWith('/platform/telemetry')) return module('export const browserSummary = () => "", track = () => {};');
    if (from.includes('/src/') && id.endsWith('/platform/placeFiles')) return module('export const placeFetch = (url) => fetch(url), askPlace = placeFetch;');
    if (/^@babylonjs\/.*(?<!\.js)$/.test(id)) return next(`${id}.js`, context);
    return next(/^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context);
  },
  load: (url, context, next) => {
    const loaded = next(url, context);
    if (url.includes('/apps/web/src/')) loaded.source = String(loaded.source).replaceAll('import.meta.env', '({ MODE: "production", DEV: false })');
    return loaded;
  },
});
const SIDE = 2 ** TILE_K + 1, ground = encodeTerrain(1, 1000, [{ size: SIDE, heights: Float32Array.from({ length: SIDE ** 2 }, (_, i) => 6 * Math.sin(i % SIDE / 60) + 6 * Math.cos(i / SIDE / 50)) }]).buffer as ArrayBuffer;
const some = (n: number) => Array.from({ length: n }, (_, i) => ({ u: (i * 0.37) % 1, v: (i * 0.61) % 1 }));
const tiles: Record<string, ArrayBufferLike> = {
  terrain: ground,
  trees: encodeWorldTrees(some(60).map((at, i) => ({ ...at, height: 6 + i % 15, kind: 0 }))).buffer,
  buildings: encodeWorldBuildings(some(20).map((at) => ({ ...at, width: 9, length: 12, heading: 1, eave: 5, ridge: 8, kind: 'house' as const }))).buffer,
};
/** What the world asked for, as the places server names it. */
export const asked = new Set<string>();
Object.assign(globalThis, {
  tileOf: (layer: string, name: string, version?: number) => { asked.add(`${layer}/${name}.bin${version ? `?v=${version}` : ''}`); return tiles[layer]?.slice(0); },
  photoOf: (name: string) => void asked.add(`imagery/${name}.jpg?v=${WORLD_PHOTO_VERSION}`),
});

/** A tile's ground is worked out once, 10 ms and more, as all have the same heights and the maps come back to the same places; each gets a copy of its own, as from the worker. */
const grounds = new Map<string, TileGround>();
Object.assign(globalThis, {
  groundOf: (tile: TileShape) => {
    const key = JSON.stringify(tile, (_, value: unknown) => (ArrayBuffer.isView(value) ? createHash('sha1').update(value as Uint8Array).digest('hex') : value));
    let made = grounds.get(key);
    if (!made) grounds.set(key, made = tileGround(tile));
    return structuredClone(made);
  },
});

const { startRenderer } = await import('../src/render/scene.ts');
type Renderer = ReturnType<typeof startRenderer>;

export const craft = (id: string) => findAircraft(id)!.flight!;
const streets: FieldMap['streets'] = [0, 150, 300].map((z) => ({ kind: 'minor', width_m: 7, points: [[-400, z], [0, z + 40], [400, z]] }));
/** One with flat ground and the town's objects, one with ground of its own and streets. */
export const MAPS: FieldMap[] = [
  { ...TOWN_AIRFIELD, id: 'a', origin: { lat: 42.1, lon: -70.7, elevation: 0 } },
  withTerrain({ ...TOWN_AIRFIELD, id: 'b', origin: { lat: 42.4, lon: -71.2, elevation: 0 }, objects: undefined, streets }, decodeTerrain(ground)),
];
export let view: Renderer;
/** What the player has chosen. */
export const chosen: { view: 'chase' | 'cockpit'; scenery: SceneryDetail } = { view: 'chase', scenery: 'low' };
before(() => {
  const state = { ...createFlightModel(craft('cadet')).state, position: [0, 30, 0] as [number, number, number] };
  const graphics = { fpsLimit: 0, fov: { cockpit: 0, chase: 0, ground: 0, onboard: 0 }, steadyTrees: 'off', season: 'summer', goggles: 'off', autoPreset: false } as const;
  view = startRenderer(new Box() as never, () => state, () => chosen.view, () => ({ x0: -500, x1: 500, z0: -500, z1: 500 }),
    (failure) => { throw new Error(`${failure.shader}: ${failure.errors}`); }, () => ({ ...PRESETS.low, ...graphics, scenery: chosen.scenery }), () => null);
  view.setSolid(() => false, () => 0);
  view.setAircraft(craft('cadet').look);
});
after(() => { view.stop(); });

/** Drawn until nothing more is on its way, and a few frames on. */
export async function settle() {
  view.setCovered(true);
  for (let calm = 0, frame = 0; calm < 12; frame++) {
    assert.ok(frame < 5000, 'the scene never gets ready');
    draw();
    await new Promise((done) => { setTimeout(done); });
    calm = view.sceneryWaits() || !view.sceneryReady() ? 0 : calm + 1;
  }
}

/** All that the scene, its engine and the page keep a list of, and how many listen to each; not what was let go in the last frame, which hears the end of this one and goes. */
export function count() {
  draw(); // Babylon lets go of a shader given up since the last frame as the next one ends (drawWrapper.js)
  const { scene } = view, engine = scene.getEngine() as unknown as { buffers: number; getLoadedTexturesCache(): unknown[] };
  const all: Record<string, number> = { buffers: engine.buffers, texturesOnGpu: engine.getLoadedTexturesCache().length };
  for (const [name, list] of Object.entries(scene)) if (Array.isArray(list) && !name.startsWith('_')) all[name] = list.length;
  const listeners = (owner: string, of: object) => {
    for (const [name, value] of Object.entries(of)) {
      const on = value instanceof Observable && value.observers.filter((o) => !o._willBeUnregistered && !(name === 'onEndFrameObservable' && o.unregisterOnNextCall)).length;
      if (on) all[`${owner}.${name}`] = (all[`${owner}.${name}`] ?? 0) + on;
    }
  };
  listeners('scene', scene);
  listeners('engine', engine);
  for (const mesh of scene.meshes) listeners('mesh', mesh);
  for (const material of scene.materials) listeners('material', material);
  for (const [name, on] of listening) all[name] = on;
  return all;
}

/** Each shader that Babylon keeps for good listens here, once however many draw with it. */
export const SHADERS = 'engine.onReleaseEffectsObservable';
/** The last round left what the second did: the first makes what every map shares. */
export function nothingStays(counts: Record<string, number>[]) {
  // One more shader may come in a later round, for what happens to be drawn before its light is ready; more in each would be a leak.
  const shaders = counts.slice(1).map((c) => c[SHADERS]);
  assert.ok(new Set(shaders).size <= 3 && shaders.at(-1)! <= shaders[0] + 3, `shaders, round by round: ${shaders.join()}`);
  assert.deepEqual({ ...counts.at(-1), [SHADERS]: 0 }, { ...counts[1], [SHADERS]: 0 });
}
