// Photos put together into one texture by the GPU, each a rectangle of it. On a 2D canvas the browser
// unpacked each photo as it was drawn, and all of the canvas then went to the graphics card again: 24 to
// 38 ms of one frame on a Galaxy S21 over Boston (docs/PERFORMANCE.md, Ground photos).
import { Constants } from '@babylonjs/core/Engines/constants';
import '@babylonjs/core/Engines/Extensions/engine.renderTarget';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { RenderTargetWrapper } from '@babylonjs/core/Engines/renderTargetWrapper';
import { EffectRenderer, EffectWrapper } from '@babylonjs/core/Materials/effectRenderer';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';

/** A photo and where it goes: its lower left and upper right corners, in shares of the texture's sides. */
export interface PlacedPhoto { photo: Texture; at: [number, number, number, number] }

/** A texture that photos are painted on. */
export interface PhotoCanvas { texture: Texture; px: number; target: RenderTargetWrapper; dispose(): void }

const NOTHING = new Color4(0, 0, 0, 0);

export function createPhotoPainter(scene: Scene) {
  const engine = scene.getEngine() as Engine;
  let quad: EffectRenderer | undefined, shader: EffectWrapper | undefined;
  /** The shader, made if it was not. */
  const wrapper = () => shader ??= new EffectWrapper({
    engine, name: 'photoPainter', uniformNames: ['at'], samplerNames: ['photo'],
    vertexShader: 'attribute vec2 position; uniform vec4 at; varying vec2 vUV; void main() { vUV = position * 0.5 + 0.5; gl_Position = vec4(mix(at.xy, at.zw, vUV) * 2.0 - 1.0, 0.0, 1.0); }',
    fragmentShader: 'varying vec2 vUV; uniform sampler2D photo; void main() { gl_FragColor = vec4(texture2D(photo, vUV).rgb, 1.0); }',
  });
  return {
    /** An empty one: see-through until something is painted on it. */
    canvas(name: string, px: number): PhotoCanvas {
      wrapper(); // asked for now: once the first photo is in, that one would wait for it
      const target = engine.createRenderTargetTexture(px, {
        generateMipMaps: true, generateDepthBuffer: false, samplingMode: Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
      });
      const texture = new Texture(null, scene);
      texture.name = name;
      texture._texture = target.texture;
      texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 8;
      texture.hasAlpha = true;
      return { texture, px, target, dispose() { texture.dispose(); target.dispose(true); } };
    },
    /** Paints the photos in this order, over what is there or on nothing; false: not yet, the shader is not ready. */
    paint({ target }: PhotoCanvas, photos: readonly PlacedPhoto[], fresh: boolean): boolean {
      quad ??= new EffectRenderer(engine);
      const painting = wrapper();
      if (!painting.isReady()) return false;
      quad.saveStates();
      // All of it: the last view drawn may have been a small one, as the video on the radio is.
      engine.bindFramebuffer(target, undefined, undefined, undefined, true);
      if (fresh) engine.clear(NOTHING, true, false);
      engine.setAlphaMode(Constants.ALPHA_DISABLE);
      quad.applyEffectWrapper(painting);
      for (const { photo, at } of photos) {
        painting.effect.setTexture('photo', photo);
        painting.effect.setFloat4('at', ...at);
        quad.draw();
      }
      engine.unBindFramebuffer(target); // makes the smaller copies
      quad.restoreStates();
      return true;
    },
    dispose() {
      quad?.dispose();
      shader?.dispose();
    },
  };
}
