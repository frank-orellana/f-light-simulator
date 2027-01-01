// A PNG file as a texture that holds no frame: its pixels are worked out by a worker, and given to the graphics card some
// rows at a time. Babylon has the browser do both at once, as the picture is first put in: 30 to 60 ms for each of the
// trees' on a fast computer (docs/PERFORMANCE.md).
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { Pixels } from './png';
import { picturesKept, pictureTurn } from './buildQueue';
import { inSlices } from './slices';

/** No pixels: why not. */
export interface PngAnswer { url: string; pixels?: Pixels; failed?: string }

/** Rows given to the card at a time: some 1 MB. */
const ROWS = 128;

let worker: Worker | undefined;
const asked = new Map<string, { resolve(pixels: Pixels): void; reject(why: Error): void }[]>();
function rest() {
  if (asked.size) return;
  worker?.terminate();
  worker = undefined;
}
function readPng(url: string): Promise<Pixels> {
  return new Promise((resolve, reject) => {
    const waiting = asked.get(url);
    if (waiting) return void waiting.push({ resolve, reject });
    if (!worker) {
      worker = new Worker(new URL('./pngWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data: { url: of, pixels, failed } }: MessageEvent<PngAnswer>) => {
        const all = asked.get(of) ?? [];
        asked.delete(of);
        for (const one of all) if (pixels) one.resolve(pixels); else one.reject(new Error(failed));
        rest();
      };
      worker.onerror = () => {
        const all = [...asked.values()].flat();
        asked.clear();
        for (const one of all) one.reject(new Error('no worker'));
        rest();
      };
    }
    asked.set(url, [{ resolve, reject }]);
    worker.postMessage(url);
  });
}

/** Gives the texture its pixels; each step takes a ms or so. */
function* upload(engine: ThinEngine, internal: InternalTexture, { width, height, rgba }: Pixels, wanted: () => boolean): Generator<undefined, void> {
  const gl = engine._gl;
  internal.width = internal.baseWidth = width;
  internal.height = internal.baseHeight = height;
  internal.format = Constants.TEXTUREFORMAT_RGBA;
  engine._bindTextureDirectly(gl.TEXTURE_2D, internal, true);
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height);
  for (let y = 0; y < height; y += ROWS) {
    yield;
    if (!wanted()) return;
    engine._bindTextureDirectly(gl.TEXTURE_2D, internal, true);
    engine._unpackFlipY(false); // the lowest row is the first already
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, width, Math.min(ROWS, height - y), gl.RGBA, gl.UNSIGNED_BYTE, rgba, 4 * y * width);
  }
  yield;
  if (!wanted()) return;
  engine.updateTextureSamplingMode(internal.samplingMode, internal, true); // makes the smaller copies
  internal.isReady = true;
}

/** The file as a texture, smaller copies and all, at once; it shows once it is in. The same file is loaded once. */
export function pngTexture(scene: Scene, url: string, onLoad?: () => void): Texture {
  const engine = scene.getEngine() as ThinEngine, cache = engine.getLoadedTexturesCache(), sampling = Constants.TEXTURE_TRILINEAR_SAMPLINGMODE;
  if (typeof Worker === 'undefined' || cache.some((t) => t.url === url)) return new Texture(url, scene, { onLoad });
  // Babylon finds it by its address, and so shares it, and loads it again itself after a lost context.
  const internal = new InternalTexture(engine, InternalTextureSource.Url);
  internal.url = url;
  internal.generateMipMaps = internal.invertY = true;
  internal.samplingMode = sampling;
  cache.push(internal);
  const texture = new Texture(url, scene, { onLoad });
  if (texture._texture !== internal) throw new Error(`Babylon did not find ${url}`);
  internal.dispose(); // the texture holds it now
  // With the graphics lost and back, Babylon has read the file again into another texture of the card's: no rows of this one into that.
  let lost = false;
  const losing = engine.onContextLostObservable.addOnce(() => { lost = true; });
  const wanted = () => !lost && !scene.isDisposed && cache.includes(internal);
  scene.addPendingData(internal);
  const done = () => {
    scene.removePendingData(internal);
    engine.onContextLostObservable.remove(losing);
  };
  readPng(new URL(url, location.href).href).then(async (pixels) => {
    // Taken for there while it waits, when nobody sees it: Babylon asks for no shader of a material whose picture is missing.
    // With one clear pixel: the card takes a texture that has none for black, and warns.
    if (picturesKept() && wanted()) {
      const gl = engine._gl;
      engine._bindTextureDirectly(gl.TEXTURE_2D, internal, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      internal.isReady = true;
      await pictureTurn(() => { internal.isReady = false; });
    }
    if (wanted()) await inSlices(upload(engine, internal, pixels, wanted), () => !wanted());
    done();
    if (!wanted()) return;
    internal.onLoadedObservable.notifyObservers(internal);
    internal.onLoadedObservable.clear();
  }).catch(() => {
    done();
    // Any other kind of PNG, or no worker to be had: as Babylon does it, which also reports a file that is not there.
    if (wanted()) engine.createTexture(url, false, true, scene, sampling, null, null, null, internal);
  });
  return texture;
}
