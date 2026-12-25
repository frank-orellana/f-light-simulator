// A board under the view in VR, showing each hand remote's raw channels with the name the
// controller database expects there, lit while moved: the way to check what the real remotes
// send against the xr-standard mapping. The game's VR test and the controller manager's VR
// check (apps/tools/game-controllers) both show it; the manager also keeps what moved (onFrame).
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import { mappingNamed } from '@f-light/core/controllers/layouts';
import { channelNames } from '@f-light/core/controllers/match';
import { SEED_DB } from '@f-light/core/controllers/seed';
import type { XrRemote } from '../input/xrRead';

const W = 1024, H = 512;

/** remotes: the remotes now, each frame; onFrame sees them too (the manager records them). */
export function createXrBoard(scene: Scene, camera: Camera, remotes: () => XrRemote[], onFrame?: (remotes: XrRemote[]) => void) {
  const plane = CreatePlane('xr-board', { width: 0.6, height: 0.3 }, scene);
  plane.parent = camera;
  plane.position = new Vector3(0, -0.35, 0.9);
  plane.rotation.x = 0.5; // tilted up towards the eyes
  plane.isPickable = false;
  const texture = new DynamicTexture('xr-board', { width: W, height: H }, scene, false);
  const material = new StandardMaterial('xr-board', scene);
  material.diffuseTexture = texture;
  material.emissiveColor = Color3.White();
  material.disableLighting = true;
  material.backFaceCulling = false;
  plane.material = material;

  const rests = new Map<string, number[]>();
  let last = 0;
  const names = (key: string) => {
    const known = mappingNamed(SEED_DB, key);
    return known ? channelNames(SEED_DB, known) : new Map<number, string>();
  };

  function draw(remotes: XrRemote[]) {
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = '#101821';
    ctx.fillRect(0, 0, W, H);
    ctx.font = '22px sans-serif';
    // Each in its own hand's column (the session lists them in any order); an unhanded one fills a free one.
    const cols: (XrRemote | undefined)[] = [remotes.find((r) => r.hand === 'left'), remotes.find((r) => r.hand === 'right')];
    for (const r of remotes.filter((q) => q.hand === 'none')) { const free = cols.findIndex((c) => !c); if (free >= 0) cols[free] = r; }
    cols.forEach((r, col) => {
      if (!r) return;
      const x = 16 + col * (W / 2);
      ctx.fillStyle = '#9fd3ff';
      ctx.fillText(`${r.hand} · ${r.profiles[0] ?? '?'}`, x, 34);
      const rest = rests.get(r.key) ?? (rests.set(r.key, [...r.values]), r.values);
      const expected = names(r.key);
      r.values.forEach((v, i) => {
        const y = 66 + i * 30;
        if (y > H - 8) return;
        const moved = Math.abs(v - (rest[i] ?? 0)) > 0.4;
        ctx.fillStyle = moved ? '#2d5f99' : '#1a232e';
        ctx.fillRect(x - 6, y - 22, W / 2 - 24, 27);
        ctx.fillStyle = '#e8ecf1';
        const channel = i < r.axes ? `axis ${i}` : `button ${i - r.axes}`;
        ctx.fillText(`${channel}  ${v.toFixed(2)}  ${expected.get(i) ?? '—'}`, x, y);
      });
    });
    texture.update();
  }

  const observer = scene.onBeforeRenderObservable.add(() => {
    const now = remotes();
    onFrame?.(now);
    const at = performance.now();
    if (at - last < 100) return; // ten updates a second is enough to read
    last = at;
    draw(now);
  });
  return {
    dispose() {
      scene.onBeforeRenderObservable.remove(observer);
      plane.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
