// The radio's screen (picture in picture): the onboard camera drawn into the box of an
// element on the page, at a lower resolution and frame rate than the main view.
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Layer } from '@babylonjs/core/Layers/layer';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { FovView } from '@f-light/core/settings';
import { createCameraRig, type CameraRig } from './cameras';

/** Pixels of the video, 16:9 like the screen. Lower than the screen's: it is a video link. */
const VIDEO = { width: 384, height: 216 };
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
  const video = new RenderTargetTexture('radioVideo', VIDEO, scene);
  video.activeCamera = rig.camera;
  // Every mesh its camera's layer mask allows. Without a list it would reuse the meshes the
  // scene picked for another camera (the display camera's: none).
  video.renderListPredicate = () => true;
  video.forceLayerMaskCheck = true;
  video.refreshRate = EVERY;

  // A camera that draws only the texture, inside the screen's box.
  const display = new UniversalCamera('radioDisplay', Vector3.Zero(), scene);
  display.inputs.clear();
  display.layerMask = SCREEN_LAYER;
  const layer = new Layer('radioScreen', null, scene, false);
  layer.texture = video;
  layer.layerMask = SCREEN_LAYER;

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
