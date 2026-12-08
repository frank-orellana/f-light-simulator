// The radio's screen (picture in picture): the onboard camera drawn into the box of an
// element on the page, at a lower resolution and frame rate than the main view.
import { Camera } from '@babylonjs/core/Cameras/camera';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { FovView } from '@f-light/core/settings';
import { createCameraRig, type CameraRig } from './cameras';

/**
 * Video width in pixels: this fraction of the screen's physical pixels, in steps of STEP and
 * at most MAX. Lower than the screen's: it is a video link, and it is cheaper to draw.
 */
const SHARPNESS = 0.6;
const STEP = 32;
const MAX = 384;
/** Video pixels for a screen box: 16:9 like the screen. */
function videoSize(cssWidth: number) {
  const width = Math.min(MAX, Math.max(STEP, Math.round((cssWidth * devicePixelRatio * SHARPNESS) / STEP) * STEP));
  return { width, height: Math.round((width * 9) / 16) };
}
/** The video is drawn every this many frames: 2 is 30 fps on a 60 Hz display. */
const EVERY = 2;
/** The only layer the display camera sees: the video, never the scene's meshes. */
const SCREEN_LAYER = 0x20000000;

export interface RadioScreen {
  /**
   * Called every frame before the scene is drawn: aims the onboard camera and places the
   * video over the element's box, or turns it all off when there is no element.
   */
  update(screen: HTMLElement | null, canvas: HTMLCanvasElement, dt: number, fov: Record<FovView, number>): void;
}

export function createRadioScreen(
  scene: Scene, plane: TransformNode, look: () => AirplaneLook | undefined, main: CameraRig,
): RadioScreen {
  const rig = createCameraRig(scene, plane, look, 'radio');

  // The onboard view, drawn into a texture.
  const video = new RenderTargetTexture('radioVideo', videoSize(0), scene);
  video.activeCamera = rig.camera;
  // Every mesh its camera's layer mask allows. Without a list it would reuse the meshes the
  // scene picked for another camera (the display camera's: none).
  video.renderListPredicate = () => true;
  video.forceLayerMaskCheck = true;
  video.refreshRate = EVERY;

  // A square showing the texture, far below the ground, and an orthographic camera that sees
  // only it, drawn inside the screen's box. Not a Babylon Layer: its shader fails to compile
  // in Firefox for Android; this uses the same material as the rest of the scene.
  const AT = new Vector3(0, -1000, 0);
  const screenMaterial = new StandardMaterial('radioScreen', scene);
  screenMaterial.disableLighting = true; // the video as it is: emissive only
  screenMaterial.diffuseColor = screenMaterial.specularColor = Color3.Black();
  screenMaterial.emissiveTexture = video;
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

  function update(screen: HTMLElement | null, canvas: HTMLCanvasElement, dt: number, fov: Record<FovView, number>) {
    const box = screen?.getBoundingClientRect();
    const area = canvas.getBoundingClientRect();
    turn(!!box && box.width > 0 && box.height > 0);
    if (!on || !box) return;
    const size = videoSize(box.width);
    if (size.width !== video.getSize().width) video.resize(size); // steps: not on every pixel of a drag
    rig.update('onboard', dt, fov);
    // Viewports are fractions of the canvas, measured from its bottom-left corner.
    display.viewport = new Viewport(
      (box.left - area.left) / area.width,
      (area.bottom - box.bottom) / area.height,
      box.width / area.width,
      box.height / area.height,
    );
  }

  return { update };
}
