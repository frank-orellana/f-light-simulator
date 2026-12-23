// Ambient occlusion on Ultra (screen space, Babylon's SSAO2): the light dims a little in
// corners, where walls meet the ground and under what stands close to something else. Only
// where the GPU can (SSAO2RenderingPipeline.IsSupported: WebGL 2), on the main camera alone,
// and never in VR or the goggles' view (the caller asks for it or not, each frame).
// It reads a geometry buffer of its own rather than the pre-pass, whose extra outputs the
// scenery's own shaders (the trees', the ground's) do not write. That buffer is drawn with
// Babylon's shader, not the materials': the trees whose shaders place their vertices
// (vegetation.ts placedByShader) are left out of it, as it would see them where their meshes
// are, not where they are drawn.
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import { reportAsyncError } from '../platform/errors';
import { placedByShader } from './vegetation';

/** How far round a point it looks for what hides the sky, m, and how far from the eye it shows. */
const RADIUS = 1.5;
const FARTHEST = 300;

export function createAmbientOcclusion(scene: Scene, camera: Camera) {
  let pipeline: SSAO2RenderingPipeline | undefined;
  let failed = false;
  const kept: AbstractMesh[] = [];

  function start() {
    try {
      pipeline = new SSAO2RenderingPipeline('ambientOcclusion', scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera], true);
      pipeline.radius = RADIUS;
      pipeline.totalStrength = 1;
      pipeline.maxZ = FARTHEST;
      pipeline.samples = 16;
      pipeline.expensiveBlur = true;
      // Drawn through it, the scene would lose the canvas's own antialiasing.
      if ('textureSamples' in pipeline) pipeline.textureSamples = 4;
      const buffer = scene.geometryBufferRenderer?.getGBuffer();
      if (buffer) {
        buffer.getCustomRenderList = (_layer, list, length) => {
          const from = list ?? scene.getActiveMeshes().data, count = list ? length : scene.getActiveMeshes().length;
          kept.length = 0;
          for (let i = 0; i < count; i++) if (!placedByShader(from[i])) kept.push(from[i]);
          return kept;
        };
      }
    } catch (e) {
      failed = true; // a screen without it, as on the other presets
      stop();
      reportAsyncError(e);
    }
  }
  function stop() {
    pipeline?.dispose(true); // and its geometry buffer
    pipeline = undefined;
    kept.length = 0;
  }

  return {
    /** Each frame: shown or not (on Ultra, out of VR and the goggles). */
    update(on: boolean) {
      on &&= !failed && SSAO2RenderingPipeline.IsSupported;
      if (on && !pipeline) start();
      else if (!on && pipeline) stop();
    },
    dispose: stop,
  };
}
