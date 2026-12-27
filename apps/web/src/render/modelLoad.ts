import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import type { ModelPlace, ModelPlaceholder } from '@f-light/core/telemetry';
import { browserSummary, track } from '../platform/telemetry';
import { debugLog } from '../platform/debug';

export interface LoadedModel {
  container: AssetContainer;
  /**
   * Resolves once every mesh of the model (added to the scene) can be drawn: its shaders
   * compiled, also while the scene is not drawn (behind the start menu). Reports the times
   * (model_load), with what showed meanwhile. Asked again: the same wait.
   */
  ready(placeholder?: ModelPlaceholder): Promise<void>;
}

const loaded = new Set<string>(); // where:name, loaded before on this page
const reported = new Set<string>();

/** Loads an aircraft model (public/models), timing the download, parse and shader compile. prepare: changes to it before its shaders are made. */
export async function loadModel(scene: Scene, name: string, where: ModelPlace, prepare?: (container: AssetContainer) => void): Promise<LoadedModel> {
  const start = performance.now();
  const response = await fetch(`models/${name}.glb` /* public/, next to index.html */);
  if (!response.ok) throw new Error(`models/${name}.glb: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const fetched = performance.now();
  const container = await LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb', name });
  prepare?.(container);
  const parsed = performance.now();
  const key = `${where}:${name}`;
  const first = !loaded.has(key);
  loaded.add(key);

  async function ready(placeholder?: ModelPlaceholder) {
    // isReady(true) starts compiling a mesh's shaders: polled till all are done.
    const done = () => container.meshes.every((m) => m.isDisposed() || m.isReady(true));
    while (!done() && !scene.isDisposed) await new Promise((r) => setTimeout(r, 16));
    if (scene.isDisposed) return;
    const total = performance.now() - start;
    const download = fetched - start, parse = parsed - fetched, compile = total - download - parse;
    debugLog(`model ${name} (${where}${first ? ', first' : ''}): ${Math.round(total)} ms = download ${Math.round(download)} + parse ${Math.round(parse)} + compile ${Math.round(compile)}${placeholder ? `, ${placeholder} meanwhile` : ''}`);
    // Every load in dev; otherwise once per model and place per page.
    if (!import.meta.env.DEV && reported.has(key)) return;
    reported.add(key);
    track({
      type: 'model_load', model: name, where, first, placeholder, bytes: bytes.length,
      download: Math.round(download), parse: Math.round(parse), compile: Math.round(compile), total: Math.round(total),
      browser: browserSummary(), gpu: (scene.getEngine() as Engine).getGlInfo?.().renderer,
    });
  }
  let waiting: Promise<void> | undefined;
  return { container, ready: (placeholder) => (waiting ??= ready(placeholder)) };
}
