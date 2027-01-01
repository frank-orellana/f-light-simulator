// Developer readout (?debug=1) of what the trees cost, per pass: the main view, the radio
// screen and the scenery's shadows (only in the frames that draw them anew: sceneryShade.ts):
// draw calls, instances of trunks and crowns, triangles; with the frame rate.
// Tapping it hides the trees, to compare frames with and without them. See docs/TREES.md,
// Step 1. Not for players: its text is not translated.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

interface Pass { draws: number; instances: number; triangles: number }

/** showTrees: shows or hides every tree (the field's: it also hides the tiles out of reach). */
export function createTreeStats(scene: Scene, getTrees: () => readonly Mesh[], showTrees: (shown: boolean) => void) {
  const passes = new Map<string, Pass>();
  let pass = 'main';
  const count = (name: string, mesh: Mesh) => {
    let p = passes.get(name);
    if (!p) passes.set(name, p = { draws: 0, instances: 0, triangles: 0 });
    const n = Math.max(1, mesh.thinInstanceCount);
    p.draws++;
    p.instances += n;
    p.triangles += n * mesh.getTotalIndices() / 3;
  };

  const watched = new WeakSet();
  const trees = new Set<Mesh>();
  let shown = true;
  /** Hooks meshes and render targets new since the last look. */
  function attach() {
    // And those gathered out of the tiles (treeGather.ts), drawn in their place.
    for (const mesh of [...getTrees(), ...scene.meshes.filter(({ name }) => name.endsWith(' gathered')) as Mesh[]]) {
      if (watched.has(mesh)) continue;
      watched.add(mesh);
      if (!shown && trees.size === 0) showTrees(false); // a new field's trees
      trees.add(mesh);
      mesh.onBeforeDrawObservable.add(() => count(pass, mesh));
      mesh.onDisposeObservable.addOnce(() => trees.delete(mesh));
    }
    for (const target of scene.customRenderTargets) { // the radio screen, the scenery's shadows
      if (watched.has(target)) continue;
      watched.add(target);
      target.onBeforeRenderObservable.add(() => { pass = target.name; });
      target.onAfterRenderObservable.add(() => { pass = 'main'; });
    }
  }

  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:9999;margin:0;padding:4px 6px;'
    + 'font:11px/1.3 monospace;color:#cfe;background:#000a;pointer-events:auto;cursor:pointer;';
  box.addEventListener('click', () => {
    shown = !shown;
    showTrees(shown);
  });
  document.body.appendChild(box);

  let frames = 0, since = performance.now();
  const k = (n: number) => n >= 1e4 ? `${Math.round(n / 1000)}k` : String(Math.round(n));
  const onFrame = scene.onAfterRenderObservable.add(() => {
    frames++;
    const now = performance.now();
    if (now - since < 1000) return;
    attach();
    const lines = [`trees ${shown ? 'on' : 'OFF'} (tap)  ${(frames * 1000 / (now - since)).toFixed(0)} fps  ${((now - since) / frames).toFixed(1)} ms`];
    let total = 0;
    for (const [name, p] of [...passes].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`${name.slice(0, 12).padEnd(12)} ${k(p.draws / frames).padStart(4)} draws ${k(p.instances / frames).padStart(5)} inst ${k(p.triangles / frames).padStart(5)} tris`);
      total += p.draws;
    }
    lines.push(`all passes ${k(total / frames)} draws a frame`);
    box.textContent = lines.join('\n');
    passes.clear();
    frames = 0;
    since = now;
  });

  return {
    dispose() {
      scene.onAfterRenderObservable.remove(onFrame);
      box.remove();
    },
  };
}
