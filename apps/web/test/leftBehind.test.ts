// What a map leaves in the scene once another is flown, and an aircraft once another is picked: nothing. The game's own renderer runs here,
// on Babylon's engine that draws nothing, with two small maps whose world tiles (ground, trees, houses) are made up. What is counted:
// everything the scene and its engine keep a list of, and who listens to them.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { after, before, test } from 'node:test';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { createFlightModel, findAircraft } from '@f-light/core/aircraft';
import { withTerrain, type FieldMap } from '@f-light/core/map';
import { PRESETS, type SceneryDetail } from '@f-light/core/settings';
import { startTiles } from '@f-light/core/startTiles';
import { decodeTerrain, encodeTerrain } from '@f-light/core/terrain';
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
let draw: ((now: number) => void) | undefined;
Object.assign(globalThis, {
  window: globalThis, self: globalThis, ...counted('window', new EventTarget()), devicePixelRatio: 1, innerWidth: 320, innerHeight: 180,
  location: new URL('http://localhost/'), localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { ...counted('document', new EventTarget()), createElement: () => new Box(), documentElement: new Box(), body: new Box(), hidden: false },
  HTMLCanvasElement: Box, XMLHttpRequest: Request, WebGL2RenderingContext: {}, requestAnimationFrame: (next: typeof draw) => { draw = next; return 1; }, cancelAnimationFrame() {}, reportError(error: unknown) { throw error; },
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
const asked = new Set<string>();
Object.assign(globalThis, {
  tileOf: (layer: string, name: string, version?: number) => { asked.add(`${layer}/${name}.bin${version ? `?v=${version}` : ''}`); return tiles[layer]?.slice(0); },
  photoOf: (name: string) => void asked.add(`imagery/${name}.jpg?v=${WORLD_PHOTO_VERSION}`),
});

const { startRenderer } = await import('../src/render/scene.ts');
type Renderer = ReturnType<typeof startRenderer>;

const craft = (id: string) => findAircraft(id)!.flight!;
const streets: FieldMap['streets'] = [0, 150, 300].map((z) => ({ kind: 'minor', width_m: 7, points: [[-400, z], [0, z + 40], [400, z]] }));
/** One with flat ground and the town's objects, one with ground of its own and streets. */
const MAPS: FieldMap[] = [
  { ...TOWN_AIRFIELD, id: 'a', origin: { lat: 42.1, lon: -70.7, elevation: 0 } },
  withTerrain({ ...TOWN_AIRFIELD, id: 'b', origin: { lat: 42.4, lon: -71.2, elevation: 0 }, objects: undefined, streets }, decodeTerrain(ground)),
];
let view: Renderer, seen: 'chase' | 'cockpit' = 'chase', scenery: SceneryDetail = 'low';
before(() => {
  const state = { ...createFlightModel(craft('cadet')).state, position: [0, 30, 0] as [number, number, number] };
  const graphics = { fpsLimit: 0, fov: { cockpit: 0, chase: 0, ground: 0, onboard: 0 }, steadyTrees: 'off', season: 'summer', goggles: 'off', autoPreset: false } as const;
  view = startRenderer(new Box() as never, () => state, () => seen, () => ({ x0: -500, x1: 500, z0: -500, z1: 500 }),
    (failure) => { throw new Error(`${failure.shader}: ${failure.errors}`); }, () => ({ ...PRESETS.low, ...graphics, scenery }), () => null);
  view.setSolid(() => false, () => 0);
  view.setAircraft(craft('cadet').look);
});
after(() => { view.stop(); });

/** Drawn until nothing more is on its way, and a few frames on. */
async function settle() {
  view.setCovered(true);
  for (let calm = 0, frame = 0; calm < 12; frame++) {
    assert.ok(frame < 5000, 'the scene never gets ready');
    draw!(performance.now());
    await new Promise((done) => { setTimeout(done); });
    calm = view.sceneryWaits() || !view.sceneryReady() ? 0 : calm + 1;
  }
}

/** All that the scene, its engine and the page keep a list of, and how many listen to each; not what was let go in the last frame, which hears the end of this one and goes. */
function count() {
  draw!(performance.now()); // Babylon lets go of a shader given up since the last frame as the next one ends (drawWrapper.js)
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
const SHADERS = 'engine.onReleaseEffectsObservable';
/** The last round left what the second did: the first makes what every map shares. */
function nothingStays(counts: Record<string, number>[]) {
  // One more shader may come in a later round, for what happens to be drawn before its light is ready; more in each would be a leak.
  const shaders = counts.slice(1).map((c) => c[SHADERS]);
  assert.ok(new Set(shaders).size <= 3 && shaders.at(-1)! <= shaders[0] + 3, `shaders, round by round: ${shaders.join()}`);
  assert.deepEqual({ ...counts.at(-1), [SHADERS]: 0 }, { ...counts[1], [SHADERS]: 0 });
}

for (const detail of ['low', 'ultra'] as const) {
  test(`ten times from one map to the other and back: nothing of them stays (${detail})`, async () => {
    scenery = detail;
    const counts: Record<string, number>[] = [];
    for (let round = 0; round < 10; round++) {
      for (const map of MAPS) {
        view.setMap(map);
        await settle();
      }
      counts.push(count());
    }
    assert.ok(counts[0].meshes > 50 && counts[0].materials > 10, 'there is something to count');
    nothingStays(counts);
  });
}

test('ten times to other graphics and back: the world keeps its trees and houses in every frame, and nothing of the old stays', async () => {
  scenery = 'low';
  view.setMap(MAPS[1]);
  await settle();
  const { scene } = view, slow = new WeakMap<object, number>(), { now } = performance;
  let frame = 0, late = 0;
  // As on a slow device: each look at the clock is 3 ms on, so a frame has time for a step or two of what is built.
  performance.now = () => now.call(performance) + (late += 3);
  // The tiles that only the test before reached to go at the next look at what is near, twice a second.
  for (let i = 0; i < 20; i++) {
    late += 100;
    draw!(performance.now());
  }
  await settle();
  /** A new material's shader takes 20 frames, as a graphics card's compiler does. */
  const made = scene.onNewMaterialAddedObservable.add((material) => {
    const from = frame, ready = material.isReadyForSubMesh;
    slow.set(material, from + 20);
    material.isReadyForSubMesh = function (...args) { return frame > from + 20 && ready.apply(this, args); };
  });
  /** The tiles to be seen of a layer: shown, and with a shader to draw them. */
  const tilesOf = (layer: string) => new Set(scene.meshes.filter((m) => m.name.startsWith(`${layer}@`) && m.isEnabled() && frame > (slow.get(m.material!) ?? -1)).map((m) => m.name.split('@')[1].split('/').slice(0, 3).join('/')));
  // Low has the shortest reach: what it shows, all show.
  const layers = ['worldTrees', 'worldBldg'].map((layer) => ({ layer, tiles: tilesOf(layer) }));
  for (const { layer, tiles } of layers) assert.ok(tiles.size, `${layer}: there is something to lose`);
  const counts: Record<string, number>[] = [], lost: string[] = [];
  for (let round = 0; round < 10; round++) {
    for (const next of ['high', 'low'] as const) {
      scenery = next;
      for (let i = 0; i < 60; i++, frame++) {
        draw!(performance.now());
        await new Promise((done) => { setTimeout(done); });
        for (const { layer, tiles } of layers) {
          const now = tilesOf(layer), gone = [...tiles].filter((tile) => !now.has(tile)).length;
          if (gone) lost.push(`${layer}, to ${next}, frame ${i}: ${gone} of ${tiles.size} tiles`);
        }
      }
      await settle();
    }
    counts.push(count());
  }
  performance.now = () => now.call(performance) + late; // never back
  scene.onNewMaterialAddedObservable.remove(made);
  assert.deepEqual(lost.slice(0, 5), [], `${lost.length} times a layer's tiles were gone`);
  nothingStays(counts);
});

test('ten times through three aircraft, each from inside too: nothing of them stays', async () => {
  const counts: Record<string, number>[] = [];
  for (let round = 0; round < 10; round++) {
    for (const id of ['whoop', 'tourer', 'cadet']) {
      view.setAircraft(craft(id).look);
      await settle();
      seen = 'cockpit';
      await settle();
      seen = 'chase';
    }
    counts.push(count());
  }
  nothingStays(counts);
});

for (const detail of ['low', 'high', 'ultra'] as const) {
  test(`what a start asks of the world is what the menu downloads ahead of it (${detail})`, async () => {
    scenery = detail;
    for (const [i, map] of MAPS.entries()) {
      view.setMap(MAPS[1 - i]);
      await settle();
      asked.clear();
      view.setMap(map);
      await settle();
      const ahead = new Set(startTiles(map, 0, 0, detail));
      assert.ok(asked.size > 20);
      // Those of zoom 3 and 6 stand in for ground and photos that are missing, as all photos are here.
      assert.deepEqual([...asked].filter((file) => !ahead.has(file) && !/^(terrain|imagery)\/[36]\//.test(file)).sort(), [], 'asked for by the flight alone: startTiles.ts');
      // Photos finer than those that are missing here, and streets where a map has no sharp photos of its own, are not asked for.
      const kinds = (files: Iterable<string>) => [...new Set([...files].map((file) => file.split('/')[0]))].filter((kind) => kind !== 'streets').sort();
      assert.deepEqual(kinds(ahead), kinds(asked));
    }
  });
}
