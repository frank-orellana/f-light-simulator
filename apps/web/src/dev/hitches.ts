// Dev only: frames that took much longer than the ones round them, with what the script did in
// them and what was built or loaded meanwhile, so a stutter felt on a phone or a headset can be
// looked up after: the dev server keeps them (e2e/perfStore.ts).
import { reportAsyncError } from '../platform/errors';
import { browserSummary } from '../platform/telemetry';
import type { Renderer, View } from '../render/scene';
import { sendPerf } from './sendPerf';

/** A frame counts from this many ms, when it is also TIMES the usual one. */
const LEAST = 20;
const TIMES = 2;
const SEND_EVERY = 10_000;
/** In one sending; a device this slow says enough with them. */
const MOST = 50;

const round = (v: number) => Math.round(v * 10) / 10;

export function createHitches() {
  let usual = 0, list: object[] = [], skipped = 0, sentAt = performance.now();
  let watched: Renderer | undefined, shaders = 0, meshes = 0, textures = 0;

  function watch(renderer: Renderer) {
    watched = renderer;
    renderer.scene.getEngine().onAfterShaderCompilationObservable.add(() => { shaders++; });
  }

  /** Each frame while flying: s seconds after the last one, drawn in this view, this dark (a lesson's scene change). */
  return (s: number, renderer: Renderer, view: View, fade = 0) => {
    if (watched !== renderer) watch(renderer);
    const ms = s * 1000, { scene } = renderer;
    const nowMeshes = scene.meshes.length, nowTextures = scene.getEngine().getLoadedTexturesCache().length;
    if (usual && ms < 1000 && ms > Math.max(LEAST, usual * TIMES)) {
      if (list.length >= MOST) skipped++;
      else {
        const { cpu, sim, scenery, draws, triangles, gpu } = renderer.cost();
        list.push({
          at: Date.now(), view, ms: round(ms), usual: round(usual), cpu: round(cpu), sim: round(sim), scenery: round(scenery),
          gpu: gpu && round(gpu), draws, triangles: Math.round(triangles / 1000),
          shaders, meshes: nowMeshes - meshes, textures: nowTextures - textures,
          fade: fade ? Math.round(fade * 100) / 100 : undefined,
          eye: renderer.cameraPosition().map(Math.round),
        });
      }
    }
    shaders = 0;
    meshes = nowMeshes;
    textures = nowTextures;
    if (ms < 1000) usual = usual ? usual * 0.95 + Math.min(ms, usual * 3) * 0.05 : ms;
    if (!list.length || performance.now() - sentAt < SEND_EVERY) return;
    sentAt = performance.now();
    sendPerf({ kind: 'hitches', version: __APP_VERSION__, browser: browserSummary(), ...renderer.info(), skipped, hitches: list }).catch(reportAsyncError);
    list = [];
    skipped = 0;
  };
}
