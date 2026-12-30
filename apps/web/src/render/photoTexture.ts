// A photo as a texture that has its room, smaller copies (mipmaps) and all, from the start. Babylon's
// own asks for the photo's, then for more as the copies are made: on a Blackview that stopped the
// picture for 0.5 to 1 s as photos of the ground came in (docs/PERFORMANCE.md, Ground photos).
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { placeFetch } from '../platform/placeFiles';

function emptyTexture(scene: Scene) {
  const texture = new Texture(null, scene);
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8; // seen at a slant
  return texture;
}

/**
 * The photo decoded, off the page's own thread. Given an image, or a bitmap in Firefox, WebGL decodes as it takes the picture:
 * a map's near photo held a computer's page for 200 ms. An image Firefox has decoded costs nothing there; to Chrome
 * it is as if it were not, and a bitmap costs it 30 ms.
 */
async function decoded(photo: Blob): Promise<{ image: ImageBitmap | HTMLImageElement; close(): void }> {
  if (!navigator.userAgent.includes('Firefox/')) {
    const image = await createImageBitmap(photo, { imageOrientation: 'flipY' }); // as textures are kept
    return { image, close: () => image.close() };
  }
  const image = new Image(), url = URL.createObjectURL(photo), close = () => URL.revokeObjectURL(url);
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    close();
    throw error;
  }
  return { image, close };
}

/** A photo as a texture, once decoded; rejected if it cannot be. */
export async function photoTexture(scene: Scene, photo: Blob): Promise<Texture> {
  return filled(scene, photo, () => emptyTexture(scene));
}

/** The photo at this address, as a texture at once, not ready until it is in; loaded: called then. */
export function photoTextureFrom(scene: Scene, url: string, loaded: (texture: Texture) => void): Texture {
  const texture = emptyTexture(scene);
  let gone = false;
  texture.onDisposeObservable.addOnce(() => { gone = true; });
  void placeFetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    const photo = await res.blob();
    if (gone) return;
    await filled(scene, photo, () => texture, () => gone);
    if (!gone) loaded(texture);
  }).catch((error: unknown) => { if (!gone && !scene.isDisposed) console.warn('A photo of the ground is missing', error); });
  return texture;
}

async function filled(scene: Scene, photo: Blob, textureOf: () => Texture, gone = () => false): Promise<Texture> {
  const { image, close } = await decoded(photo);
  try {
    if (gone()) return textureOf();
    if (scene.isDisposed) throw new Error('the scene is gone');
    const { width, height } = image, engine = scene.getEngine() as ThinEngine, gl = engine._gl;
    const internal = new InternalTexture(engine, InternalTextureSource.Raw);
    internal.width = internal.baseWidth = width;
    internal.height = internal.baseHeight = height;
    internal.format = Constants.TEXTUREFORMAT_RGBA;
    engine._bindTextureDirectly(gl.TEXTURE_2D, internal, true);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height);
    engine._unpackFlipY(true); // an image's; a bitmap is turned already
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
    engine.updateTextureSamplingMode(Constants.TEXTURE_TRILINEAR_SAMPLINGMODE, internal, true); // makes the copies
    internal.isReady = true;
    engine.getLoadedTexturesCache().push(internal);
    const texture = textureOf();
    texture._texture = internal;
    return texture;
  } finally {
    close();
  }
}
