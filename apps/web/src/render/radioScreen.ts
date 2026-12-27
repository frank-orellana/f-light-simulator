// The radio's screen (picture in picture): the onboard camera (a drone's FPV camera) drawn
// into the box of an element on the page, at a lower resolution and frame rate than the main view.
import { Camera } from '@babylonjs/core/Cameras/camera';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { FovView, VideoQuality } from '@f-light/core/settings';
import { createCameraRig, type CameraRig, type SolidAt } from './cameras';
import { skipTiles } from './treeBatch';

/**
 * Per quality: sharpness, the video's width as a fraction of the screen's physical pixels
 * (lower than the screen's: it is a video link, and cheaper); max, its largest width; every,
 * drawn every this many frames (2 is 30 fps on a 60 Hz display).
 */
const QUALITY: Record<VideoQuality, { sharpness: number; max: number; every: number }> = {
  low: { sharpness: 0.4, max: 256, every: 3 },
  medium: { sharpness: 0.6, max: 384, every: 2 },
  high: { sharpness: 0.8, max: 512, every: 1 },
};
/** Widths change in steps, so dragging the screen does not resize the video every pixel. */
const STEP = 32;
/** Video pixels for a screen box: 16:9 like the screen. */
function videoSize(cssWidth: number, quality: VideoQuality) {
  const { sharpness, max } = QUALITY[quality];
  const width = Math.min(max, Math.max(STEP, Math.round((cssWidth * devicePixelRatio * sharpness) / STEP) * STEP));
  return { width, height: Math.round((width * 9) / 16) };
}
/** The only layer the display camera sees: the video, never the scene's meshes. */
const SCREEN_LAYER = 0x20000000;

export interface RadioScreen {
  /**
   * Called every frame before the scene is drawn: aims the onboard camera and places the
   * video over the element's box, or turns it all off when there is no element.
   */
  update(
    screen: HTMLElement | null, canvas: HTMLCanvasElement, dt: number,
    fov: Record<FovView, number>, quality: VideoQuality,
  ): void;
  /** Turns it off now (immersive VR, whose camera must stay the active one). */
  off(): void;
}

/**
 * skip: meshes its camera, at eye, leaves out though it could see them (far trees and houses).
 */
export function createRadioScreen(
  scene: Scene, plane: TransformNode, look: () => AirplaneLook | undefined, main: CameraRig,
  skip: (mesh: AbstractMesh, eye: Vector3) => boolean, groundAt: (x: number, z: number) => number, solidAt: SolidAt,
): RadioScreen {
  const rig = createCameraRig(scene, plane, look, 'radio', groundAt, solidAt);

  // The onboard view, drawn into a texture.
  const video = new RenderTargetTexture('radioVideo', videoSize(0, 'low'), scene);
  video.activeCamera = rig.camera;
  skipTiles(rig.camera, skip); // the trees', drawn in batches
  // The meshes its camera's layer mask allows, in its sight, but those skipped. A list of our
  // own, not renderListPredicate or renderList: Babylon watches that one, and filling it again
  // each frame marks every mesh of the scene to have its materials' lights worked out again
  // (14 ms a frame in the ground view on a desktop). Nor the meshes the scene picked for
  // another camera, as without a list (the display camera's: none).
  const list: AbstractMesh[] = [];
  video.getCustomRenderList = () => {
    const { data, length } = scene.getActiveMeshCandidates(); // without the hidden trees (field.ts)
    const eye = rig.camera.globalPosition;
    list.length = 0;
    for (let i = 0; i < length; i++) {
      const mesh = data[i];
      if (!mesh.isVisible || !mesh.isEnabled()) continue;
      mesh.computeWorldMatrix(); // the aircraft has just moved
      // skip last: most are out of sight.
      if ((mesh.alwaysSelectAsActiveMesh || mesh.isInFrustum(scene.frustumPlanes)) && !skip(mesh, eye)) list.push(mesh);
    }
    return list;
  };
  video.forceLayerMaskCheck = true;

  // A square showing the texture, far below the ground, and an orthographic camera that sees
  // only it, drawn inside the screen's box. Not a Babylon Layer: its shader fails to compile
  // in Firefox for Android; this uses the same material as the rest of the scene.
  const AT = new Vector3(0, -1000, 0);
  const screenMaterial = new StandardMaterial('radioScreen', scene);
  screenMaterial.disableLighting = true; // the video as it is: emissive only
  screenMaterial.diffuseColor = screenMaterial.specularColor = Color3.Black();
  screenMaterial.emissiveTexture = video;
  screenMaterial.freeze(); // never changed: the video resizes, but stays the same texture
  const square = MeshBuilder.CreatePlane('radioScreen', { size: 1 }, scene);
  square.position.copyFrom(AT);
  square.material = screenMaterial;
  square.layerMask = SCREEN_LAYER;
  square.freezeWorldMatrix();

  const display = new UniversalCamera('radioDisplay', AT.add(new Vector3(0, 0, -1)), scene);
  display.inputs.clear();
  display.setTarget(AT);
  display.mode = Camera.ORTHOGRAPHIC_CAMERA; // the square fills the viewport, whatever its shape
  display.orthoLeft = display.orthoBottom = -0.5;
  display.orthoRight = display.orthoTop = 0.5;
  display.minZ = 0.5;
  display.maxZ = 1.5;
  display.layerMask = SCREEN_LAYER;
  display.viewport = new Viewport(0, 0, 1, 1); // moved every frame, not replaced: no garbage

  let on = false;
  function turn(value: boolean) {
    if (value === on) return;
    on = value;
    const targets = scene.customRenderTargets;
    if (on) targets.push(video);
    else targets.splice(targets.indexOf(video), 1);
    scene.activeCameras = on ? [main.camera, display] : [];
    scene.activeCamera = main.camera; // drawing with several cameras leaves another one active
  }

  function update(
    screen: HTMLElement | null, canvas: HTMLCanvasElement, dt: number,
    fov: Record<FovView, number>, quality: VideoQuality,
  ) {
    const box = screen?.getBoundingClientRect();
    turn(!!box && box.width > 0 && box.height > 0);
    if (!on || !box) return; // most frames: no screen, and no layout read for the canvas
    const area = canvas.getBoundingClientRect();
    const size = videoSize(box.width, quality);
    if (size.width !== video.getSize().width) video.resize(size);
    // Only on a change: setting it restarts the count, and the video would draw every frame.
    if (video.refreshRate !== QUALITY[quality].every) video.refreshRate = QUALITY[quality].every;
    // A drone's radio shows what its FPV camera sends; an airplane's, the onboard camera.
    rig.update(look()?.cockpit.fpv ? 'cockpit' : 'onboard', dt, fov);
    // Viewports are fractions of the canvas, measured from its bottom-left corner.
    const v = display.viewport;
    v.x = (box.left - area.left) / area.width;
    v.y = (area.bottom - box.bottom) / area.height;
    v.width = box.width / area.width;
    v.height = box.height / area.height;
  }

  return { update, off: () => turn(false) };
}
