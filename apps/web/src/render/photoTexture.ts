// A photo as a texture that has its room, smaller copies (mipmaps) and all, from the start. Babylon's
// own asks for the photo's, then for more as the copies are made: on a Blackview that stopped the
// picture for 0.5 to 1 s as photos of the ground came in (docs/PERFORMANCE.md, Ground photos).
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

export interface PhotoTask { id: number; photo: Blob; options: ImageBitmapOptions }
/** No image: it could not be read there. */
export interface PhotoAnswer { id: number; image?: ImageBitmap }

const OPTIONS: ImageBitmapOptions = { imageOrientation: 'flipY' }; // as textures are kept
const onPage = (photo: Blob) => createImageBitmap(photo, OPTIONS);
let worker: Worker | undefined, last = 0;
const asked = new Map<number, { photo: Blob; resolve(image: ImageBitmap | Promise<ImageBitmap>): void }>();
/** No worker to be had, or it failed: from now on as the page can. */
function without() {
  worker = undefined;
  last = -1;
  for (const { photo, resolve } of asked.values()) resolve(onPage(photo));
  asked.clear();
}

/**
 * The photo decoded, by a worker, for photoTexture or to be closed; rejected if it cannot be. Made on the page, Chrome
 * turns it over there: 1 to 2 ms of a headset's for each of 512 pixels.
 */
export function readPhoto(photo: Blob): Promise<ImageBitmap> {
  if (last >= 0 && !worker) try {
    worker = new Worker(new URL('./photoWorker.ts', import.meta.url), { type: 'module' });
    worker.onerror = without;
    worker.onmessage = ({ data: { id, image } }: MessageEvent<PhotoAnswer>) => {
      const one = asked.get(id);
      asked.delete(id);
      if (one) one.resolve(image ?? onPage(one.photo));
      else image?.close();
    };
  } catch {
    without();
  }
  const by = worker;
  if (!by) return onPage(photo);
  return new Promise((resolve) => {
    asked.set(++last, { photo, resolve });
    by.postMessage({ id: last, photo, options: OPTIONS } satisfies PhotoTask);
  });
}

/** A decoded photo as a texture; it is closed. */
export function photoTexture(scene: Scene, image: ImageBitmap): Texture {
  try {
    if (scene.isDisposed) throw new Error('the scene is gone');
    const { width, height } = image, engine = scene.getEngine() as ThinEngine, gl = engine._gl;
    const internal = new InternalTexture(engine, InternalTextureSource.Raw);
    internal.width = internal.baseWidth = width;
    internal.height = internal.baseHeight = height;
    internal.format = Constants.TEXTUREFORMAT_RGBA;
    engine._bindTextureDirectly(gl.TEXTURE_2D, internal, true);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
    engine.updateTextureSamplingMode(Constants.TEXTURE_TRILINEAR_SAMPLINGMODE, internal, true); // makes the copies
    internal.isReady = true;
    engine.getLoadedTexturesCache().push(internal);
    const texture = new Texture(null, scene);
    texture._texture = internal;
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.anisotropicFilteringLevel = 8; // seen at a slant
    return texture;
  } finally {
    image.close();
  }
}
