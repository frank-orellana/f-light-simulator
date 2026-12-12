// Aircraft models (public/models/<name>.glb, tools/models/build.ts) for the setup screen's
// preview and the flight. Each file is fetched once per page and its bytes kept; each scene
// parses a model once and keeps it, and every use gets a copy of it that shares its materials:
// a model flown again (each flight rebuilds the aircraft) shows at once, its shaders built.
// Each load is timed in three parts: download (or the kept bytes), parse (glTF to meshes and
// materials) and compile (until every mesh can be drawn: its shaders), and reported as a
// model_load event: every load on the dev server, for testing on devices; the first of each
// model and place per page load otherwise.
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import type { ModelPlace, ModelPlaceholder } from '@f-light/core/telemetry';
import { debugLog } from '../platform/debug';
import { browserSummary, track } from '../platform/telemetry';

const files = new Map<string, Promise<Uint8Array>>();
/** The model's file, fetched once per page (and again after a failure). */
function modelFile(name: string) {
  let file = files.get(name);
  if (!file) {
    file = fetch(`models/${name}.glb` /* public/, next to index.html */).then(async (r) => {
      if (!r.ok) throw new Error(`models/${name}.glb: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    });
    file.catch(() => files.delete(name));
    files.set(name, file);
  }
  return file;
}

interface Parsed { container: AssetContainer; bytes: number; download: number; parse: number }
const parsedIn = new WeakMap<Scene, Map<string, Promise<Parsed>>>();
/** The model parsed in this scene, once (prepare runs on it then), its meshes not in the scene. */
function parsedModel(scene: Scene, name: string, prepare: (model: AssetContainer) => void) {
  let models = parsedIn.get(scene);
  if (!models) parsedIn.set(scene, models = new Map());
  let parsed = models.get(name);
  if (!parsed) {
    parsed = (async () => {
      const start = performance.now();
      const bytes = await modelFile(name);
      const fetched = performance.now();
      const container = await LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb', name: `${name}.glb` });
      prepare(container);
      return { container, bytes: bytes.byteLength, download: fetched - start, parse: performance.now() - fetched };
    })();
    parsed.catch(() => models.delete(name));
    models.set(name, parsed);
  }
  return parsed;
}

const reported = new Set<string>();

export interface LoadedModel {
  /** The copy's top nodes, in the scene and hidden (not enabled) until shown. */
  roots: Node[];
  /** All its meshes and transform nodes. */
  meshes: AbstractMesh[];
  transformNodes: TransformNode[];
  /** Resolves when every mesh can be drawn (its shaders compiled); then reports the load. placeholder: what showed meanwhile. */
  ready(placeholder?: ModelPlaceholder): Promise<void>;
  dispose(): void;
}

/**
 * A copy of a model in this scene, hidden, timed (see the header). prepare: what the scene
 * does to the model's materials, once (they are shared by its copies).
 */
export async function loadModel(
  scene: Scene, name: string, where: ModelPlace, prepare: (model: AssetContainer) => void = () => {},
): Promise<LoadedModel> {
  const start = performance.now(), first = !files.has(name), known = parsedIn.get(scene)?.has(name) ?? false;
  const parsed = await parsedModel(scene, name, prepare);
  const copy = parsed.container.instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
  for (const root of copy.rootNodes) root.setEnabled(false);
  const meshes = copy.rootNodes.flatMap((r) => r.getChildMeshes(false));
  const transformNodes = copy.rootNodes.flatMap((r) => (r as TransformNode).getChildTransformNodes?.(false) ?? []);
  return {
    roots: copy.rootNodes, meshes, transformNodes,
    dispose: () => copy.dispose(),
    async ready(placeholder) {
      // Asking starts the shaders compiling, hidden meshes' too; asked again each frame
      // (not each render: the preview draws only when something changed).
      await new Promise<void>((resolve) => {
        const check = () => {
          if (scene.isDisposed || meshes.every((m) => m.isDisposed() || m.isReady(true))) resolve();
          else requestAnimationFrame(check);
        };
        check();
      });
      // A model parsed before (by an earlier load in this scene) took no download or parse now.
      const download = known ? 0 : Math.round(parsed.download), parse = known ? 0 : Math.round(parsed.parse);
      const total = Math.round(performance.now() - start), compile = Math.max(0, total - download - parse);
      debugLog(`model ${name} (${where}${first ? ', first' : ''}${known ? ', parsed before' : ''}): ${total} ms = `
        + `download ${download} + parse ${parse} + compile ${compile}${placeholder ? `, ${placeholder} meanwhile` : ''}`);
      const key = `${where}:${name}`;
      if (!import.meta.env.DEV && reported.has(key)) return;
      reported.add(key);
      track({
        type: 'model_load', model: name, where, first, download, parse, compile, total, bytes: parsed.bytes, placeholder,
        browser: browserSummary(), gpu: (scene.getEngine() as Engine).getGlInfo?.().renderer,
      });
    },
  };
}
