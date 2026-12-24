// A photo as a texture that has its room, smaller copies (mipmaps) and all, from the start. Babylon's
// own asks for the photo's, then for more as the copies are made: on a Blackview that stopped the
// picture for 0.5 to 1 s as photos of the ground came in (docs/PERFORMANCE.md, Ground photos).
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

function textureOf(scene: Scene, internal: InternalTexture) {
  const texture = new Texture(null, scene);
  texture._texture = internal;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8; // seen at a slant
  return texture;
}

/** A photo as a texture, once decoded; rejected if it cannot be. */
export async function photoTexture(scene: Scene, photo: Blob): Promise<Texture> {
  const image = await createImageBitmap(photo, { imageOrientation: 'flipY' }); // as textures are kept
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
    return textureOf(scene, internal);
  } finally {
    image.close();
  }
}

/** The same photo, to be placed differently, without another copy; each is disposed of on its own. */
export function samePhoto(of: Texture): Texture {
  of._texture!.incrementReferences();
  return textureOf(of.getScene()!, of._texture!);
}
