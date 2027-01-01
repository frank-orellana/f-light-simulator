// The VR check (docs/CONTROLLER_DB.md, "Quest 3 remotes"): a plain scene, immersive VR and the
// game's channel board (@web/render/xr), recording what each remote sent (xrRecord) for the
// Seen in VR card. Above the channel board, the remotes' sheet (remotesSheet.ts): what each
// part does in the game, the parts lit while pressed. Kept in this app because a browser keeps
// that record per address.
import { Engine } from '@babylonjs/core/Engines/engine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { readXrRemotes, type XrRemote } from '@web/input/xrRead';
import { drawFrames, renderScene } from '@web/render/frames';
import { enterVr } from '@web/render/xr';
import { drawRemotesSheet, type RemotePart } from '@web/render/xrRemotesDrawing';
import { recordXr } from './xrRecord';
import type { RemotesSheet } from './remotesSheet';

/** The sheet's canvas, px, and its board, m: above the channel board, a little further off. */
const SHEET_W = 1200, SHEET_H = 840, BOARD_W = 0.66;
/** A channel this far from where it first rested is pressed. */
const PRESSED = 0.4;

/** Enters VR over a plain floor; onEnd runs once the session ends and the scene is gone. */
export async function startVrCheck(canvas: HTMLCanvasElement, sheet: RemotesSheet, onEnd: () => void) {
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  scene.activeCamera = new FreeCamera('eyes', new Vector3(0, 1.6, 0), scene);
  new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  CreateGround('floor', { width: 20, height: 20 }, scene);
  drawFrames(scene, () => renderScene(scene));
  const close = () => { engine.stopRenderLoop(); scene.dispose(); engine.dispose(); };
  let seen: XrRemote[] = [];
  try {
    const { camera } = await enterVr(scene, readXrRemotes, () => { close(); onEnd(); }, (remotes) => {
      seen = remotes;
      recordXr(remotes);
    });
    sheetBoard(scene, camera, sheet, () => seen);
  } catch (e) {
    close();
    throw e;
  }
}

/** The sheet on a board riding the head, redrawn ten times a second with what is pressed. */
function sheetBoard(scene: Scene, camera: Camera, sheet: RemotesSheet, remotes: () => XrRemote[]) {
  const plane = CreatePlane('xr-sheet', { width: BOARD_W, height: BOARD_W * SHEET_H / SHEET_W }, scene);
  plane.parent = camera;
  plane.position = new Vector3(0, 0.12, 1.1);
  plane.isPickable = false;
  const texture = new DynamicTexture('xr-sheet', { width: SHEET_W, height: SHEET_H }, scene, true);
  const material = new StandardMaterial('xr-sheet', scene);
  material.diffuseTexture = texture;
  material.emissiveColor = Color3.White();
  material.disableLighting = true;
  material.backFaceCulling = false;
  plane.material = material;
  const rests = new Map<string, number[]>();
  let last = 0, shown = '';
  scene.onBeforeRenderObservable.add(() => {
    const at = performance.now();
    if (at - last < 100) return;
    last = at;
    const lit = { left: new Set<RemotePart>(), right: new Set<RemotePart>() };
    for (const r of remotes()) {
      if (r.hand === 'none') continue;
      const rest = rests.get(r.key) ?? (rests.set(r.key, [...r.values]), r.values);
      r.values.forEach((v, i) => {
        const part = sheet.parts[r.hand as 'left' | 'right'].get(i);
        if (part && Math.abs(v - (rest[i] ?? 0)) > PRESSED) lit[r.hand as 'left' | 'right'].add(part);
      });
    }
    const key = JSON.stringify([[...lit.left], [...lit.right]]);
    if (key === shown) return;
    shown = key;
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, SHEET_W, SHEET_H);
    drawRemotesSheet(ctx, SHEET_W, SHEET_H, sheet.labels, lit, sheet.titles);
    texture.update();
  });
}
