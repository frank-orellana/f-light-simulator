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

/** A photo decoded. A frame is still to be turned over, as it is put in the texture. */
export type DecodedPhoto = ImageBitmap | VideoFrame;
/**
 * Firefox decodes a photo on the page whatever asks for it, a worker too, and then again some of them as they are put in the texture:
 * 260 ms for a map's own. Only its decoder of moving pictures works beside the page. In Chrome those frames are slower to put in.
 */
const beside = typeof ImageDecoder !== 'undefined' && typeof navigator !== 'undefined' && navigator.userAgent.includes('Firefox/');
async function asFrame(photo: Blob): Promise<VideoFrame> {
  const decoder = new ImageDecoder({ data: await photo.arrayBuffer(), type: photo.type || 'image/jpeg' });
  try {
    return (await decoder.decode()).image;
  } finally {
    decoder.close();
  }
}

/** The photo decoded, for photoTexture or to be closed; rejected if it cannot be. */
export const readPhoto = (photo: Blob): Promise<DecodedPhoto> => (beside ? asFrame(photo).catch(() => byWorker(photo)) : byWorker(photo));

/** Made on the page, Chrome turns it over there: 1 to 2 ms of a headset's for each of 512 pixels. */
function byWorker(photo: Blob): Promise<ImageBitmap> {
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
export function photoTexture(scene: Scene, image: DecodedPhoto): Texture {
  try {
    if (scene.isDisposed) throw new Error('the scene is gone');
    const frame = 'displayWidth' in image, width = frame ? image.displayWidth : image.width, height = frame ? image.displayHeight : image.height, engine = scene.getEngine() as ThinEngine, gl = engine._gl;
    const internal = new InternalTexture(engine, InternalTextureSource.Raw);
    internal.width = internal.baseWidth = width;
    internal.height = internal.baseHeight = height;
    internal.format = Constants.TEXTUREFORMAT_RGBA;
    engine._bindTextureDirectly(gl.TEXTURE_2D, internal, true);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height);
    engine._unpackFlipY(frame); // the worker has turned the others over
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
