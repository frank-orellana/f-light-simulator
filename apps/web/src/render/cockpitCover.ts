// What the aircraft hides of the view on board: its parts drawn once into a few thousand squares, wider than the
// picture, and read back without waiting. A tree wholly behind them needs no model (nearestTrees.ts). The camera's eye
// stays where it is on the aircraft, so the drawing holds until the head turns or the aircraft changes; it is kept in
// the aircraft's own axes, so a bank or a buffet needs no other.
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { reportAsyncError } from '../platform/errors';
import { CoverGrid } from './coverGrid';
import { OWN_NEAR } from './cameras';

const WIDE = 128, HIGH = 80;
/** Drawn this much wider than the picture on each side, and at most to here from its middle, rad. */
const MARGIN = 0.2, WIDEST = 1.3;
/** Drawn again once the head has turned this far, rad (its cosine), and no sooner than this after the last, s. */
const TURNED = Math.cos(0.12), WAIT = 0.25;

/**
 * Whether a tree is wholly behind the aircraft: x, y, z, its middle from the camera, world axes; half, wide, how far it reaches from there
 * up and down, and to its sides, m. In one list, the same for all: five numbers handed over by themselves are five objects made for each tree.
 */
export type Hidden = (tree: Float64Array) => boolean;

/** skip: parts that do not count: those that move. */
export function createCockpitCover(scene: Scene, plane: TransformNode, skip: (mesh: AbstractMesh) => boolean) {
  const engine = scene.getEngine() as Engine, grid = new CoverGrid(WIDE, HIGH);
  /** The drawing's axes in the aircraft's own, and in the world now. */
  const axes = [new Vector3(), new Vector3(), new Vector3()], now = [new Vector3(), new Vector3(), new Vector3()], ahead = new Vector3();
  const inverse = new Quaternion();
  let target: RenderTargetTexture | undefined, lens: FreeCamera | undefined, ready = false, asked = 0, since = Infinity, across = 1, high = 1, tall = 0;
  const looks = new Map<string, StandardMaterial>();
  /** Plain, showing the same sides of a surface as its own material. */
  function lookOf(mesh: AbstractMesh) {
    const m = mesh.material!, key = `${m.backFaceCulling} ${m.cullBackFaces} ${m.sideOrientation}`;
    let look = looks.get(key);
    if (!look) {
      looks.set(key, look = new StandardMaterial('cockpitCover', scene));
      look.meshMap = null; // Babylon's list of what wears it: a part worn in this drawing alone stays there for good once its aircraft is gone
      look.disableLighting = true;
      look.fogEnabled = false;
      look.emissiveColor = Color3.White();
      look.backFaceCulling = m.backFaceCulling;
      look.cullBackFaces = m.cullBackFaces;
      look.sideOrientation = m.sideOrientation;
    }
    return look;
  }

  function draw(camera: Camera) {
    lens ??= new FreeCamera('cockpitCover', Vector3.Zero(), scene, false);
    if (!target) {
      target = new RenderTargetTexture('cockpitCover', { width: WIDE, height: HIGH }, scene, { generateMipMaps: false, samplingMode: Constants.TEXTURE_NEAREST_SAMPLINGMODE });
      target.clearColor = new Color4(0, 0, 0, 0);
      target.activeCamera = lens;
      target.ignoreCameraViewport = true;
    }
    const parts = plane.getChildMeshes().filter((mesh) => mesh.isEnabled() && mesh.isVisible && mesh.getTotalVertices() > 0 && (mesh.layerMask & camera.layerMask) !== 0
      && !skip(mesh) && mesh.material && !mesh.material.needAlphaBlendingForMesh(mesh) && !mesh.material.needAlphaTestingForMesh(mesh));
    target.renderList = parts;
    for (const mesh of parts) {
      mesh.computeWorldMatrix(true);
      target.setMaterialForRendering(mesh, lookOf(mesh));
    }
    // Their little program is made on the first flight aboard: drawn once it is there. Asked for in the drawing's own pass: in the
    // picture's it would take the place of the parts' own programs, and as their materials are frozen they would stay black.
    const pass = engine.currentRenderPassId;
    engine.currentRenderPassId = target.renderPassId;
    const made = parts.every((mesh) => lookOf(mesh).isReady(mesh));
    engine.currentRenderPassId = pass;
    if (!made) return false;
    lens.layerMask = camera.layerMask;
    lens.position.copyFrom(camera.globalPosition);
    lens.rotationQuaternion ??= new Quaternion();
    lens.rotationQuaternion.copyFrom(camera.absoluteRotation);
    lens.updateUpVectorFromRotation = true;
    lens.minZ = OWN_NEAR; // all of it one colour: no depth to tell apart
    lens.maxZ = 100;
    const half = Math.tan(camera.fov / 2), aspect = engine.getAspectRatio(camera), up = camera.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED ? half / aspect : half;
    high = Math.tan(Math.min(Math.atan(up) + MARGIN, WIDEST));
    across = Math.tan(Math.min(Math.atan(up * aspect) + MARGIN, WIDEST));
    lens.freezeProjectionMatrix(Matrix.PerspectiveFovLH(2 * Math.atan(high), across / high, lens.minZ, lens.maxZ, engine.isNDCHalfZRange, 0, engine.useReverseDepthBuffer));
    plane.rotationQuaternion!.conjugateToRef(inverse);
    [Vector3.RightReadOnly, Vector3.UpReadOnly, Vector3.LeftHandedForwardReadOnly].forEach((axis, i) => {
      camera.getDirectionToRef(axis, axes[i]);
      axes[i].applyRotationQuaternionInPlace(inverse);
    });
    const pixels = new Uint8Array(4 * WIDE * HIGH), mine = ++asked, gl = WebGL2RenderingContext;
    ready = false;
    target.onAfterRenderObservable.addOnce(() => { // its framebuffer still bound
      engine._readPixelsAsync(0, 0, WIDE, HIGH, gl.RGBA, gl.UNSIGNED_BYTE, pixels)?.then(() => {
        if (mine !== asked || scene.isDisposed) return;
        grid.set((at) => pixels[4 * at + 3] > 127); // not its colour, which the corners of a part may tint
        ready = true;
      }).catch(reportAsyncError);
    });
    target.render();
    return true;
  }

  /** Of each axis: how upright it is, and how level, 0..1. */
  const upright = [0, 0, 0], level = [0, 0, 0];
  const hidden: Hidden = (tree) => {
    const x = tree[0], y = tree[1], z = tree[2], half = tree[3], wide = tree[4], r = now[0], u = now[1], a = now[2];
    const along = x * a.x + y * a.y + z * a.z, deep = half * upright[2] + wide * level[2], nearest = along - deep;
    if (nearest <= 0) return false;
    // Its middle on the drawing, and as far each way as an upright cylinder round it can reach at its nearest.
    const side = (x * r.x + y * r.y + z * r.z) / along, rise = (x * u.x + y * u.y + z * u.z) / along;
    return grid.hides(side / across, rise / high,
      (half * upright[0] + wide * level[0] + Math.abs(side) * deep) / nearest / across, (half * upright[1] + wide * level[1] + Math.abs(rise) * deep) / nearest / high);
  };
  function turnAxes() {
    for (let i = 0; i < 3; i++) {
      axes[i].rotateByQuaternionToRef(plane.rotationQuaternion!, now[i]);
      upright[i] = Math.min(Math.abs(now[i].y), 1);
      level[i] = Math.sqrt(1 - upright[i] ** 2);
    }
  }
  return {
    /** Each frame on board, camera and aircraft placed: what tells the trees behind it, once there is a drawing. */
    update(dt: number, camera: Camera): Hidden | undefined {
      if (engine.webGLVersion < 2) return; // cannot be read back without waiting
      since += dt;
      turnAxes();
      camera.getDirectionToRef(Vector3.LeftHandedForwardReadOnly, ahead);
      const seen = camera.fov * engine.getAspectRatio(camera);
      if (since > WAIT && (!asked || seen !== tall || Vector3.Dot(ahead, now[2]) < TURNED) && draw(camera)) {
        since = 0;
        tall = seen;
        turnAxes();
      }
      return ready ? hidden : undefined;
    },
    /** The aircraft's parts are others, or another view shows other ones: drawn again. */
    changed() { ready = false; tall = NaN; asked++; since = Infinity; },
    dispose() {
      asked++;
      target?.dispose();
      lens?.dispose();
      for (const look of looks.values()) look.dispose();
    },
  };
}
