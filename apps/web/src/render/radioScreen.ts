// The pilot's radio in the flat Ground view: its model (radioModel.ts) over the view, placed so that its
// screen fills the box of an element on the page, leaning back as a pilot holds it (radioView.ts). The screen shows the onboard camera (a drone's FPV
// camera), at a lower resolution and frame rate than the main view.
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { FovView, VideoQuality } from '@f-light/core/settings';
import { createCameraRig, type CameraRig, type SolidAt } from './cameras';
import type { OtherView } from './nearestTrees';
import { createRadioModel, radioScreenPlace } from './radioModel';
import { RADIO_EYE, RADIO_LEAN, RADIO_SHAPE, type RadioAt } from './radioView';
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
/** Video pixels for a screen box, of the shape of the model's screen. */
function videoSize(cssWidth: number, quality: VideoQuality) {
  const { sharpness, max } = QUALITY[quality];
  const width = Math.min(max, Math.max(STEP, Math.round((cssWidth * devicePixelRatio * sharpness) / STEP) * STEP));
  return { width, height: Math.round(width * RADIO_SHAPE) };
}
/** The only layer the display camera sees: the radio, never the scene's meshes; no other camera sees it. */
const RADIO_LAYER = 0x20000000;
/** What the display camera sees each way from the screen's middle, m at its distance: the whole radio, whose near end looks larger. */
const ASIDE = 0.2, ABOVE = 0.28;

/** The radio as the page has it. */
export interface RadioOnPage {
  /** The element its screen fills, before the lean. */
  box: HTMLElement;
  /** Where that element is, kept up to date: reading it costs no layout. The same object each time. */
  at: Readonly<RadioAt>;
  /** Each gimbal's stick (x to the pilot's right, y up, -1..1); the same objects each time. */
  gimbals(): readonly { x: number; y: number }[];
}

export interface RadioScreen {
  /** What its video shows, while it is on. */
  readonly view: OtherView | undefined;
  /**
   * Called every frame before the scene is drawn: aims the onboard camera, places the radio
   * by its place on the page and moves its sticks, or turns it all off when it is not on the page.
   */
  update(
    onPage: RadioOnPage | null, canvas: HTMLCanvasElement, dt: number,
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

  // The model far below the ground, its screen's middle there, and a camera before that screen and below its
  // middle, so that the radio leans back. Babylon clears the depth before a second camera.
  const place = radioScreenPlace(), at = new Vector3(0, -1000, 0), eye = RADIO_EYE * place.width, lean = RADIO_LEAN * Math.PI / 180;
  const before = place.facing.scale(eye * Math.cos(lean)).subtractInPlace(place.up.scale(eye * Math.sin(lean)));
  const display = new UniversalCamera('radioDisplay', at.add(before), scene);
  display.inputs.clear();
  display.setTarget(at);
  display.fov = 2 * Math.atan(ABOVE / eye);
  display.minZ = 0.05;
  display.maxZ = 1.2;
  display.layerMask = RADIO_LAYER;
  display.viewport = new Viewport(0, 0, 1, 1); // moved every frame, not replaced: no garbage
  /** Made when the radio is first shown. */
  let model: ReturnType<typeof createRadioModel> | undefined;
  const stand = new TransformNode('radioStand', scene);
  at.subtractToRef(place.middle, stand.position);
  function createModel() {
    const made = createRadioModel(scene, stand, video, false); // its antennas would stand before the aircraft
    for (const mesh of made.meshes) mesh.layerMask = RADIO_LAYER;
    return made;
  }

  /** The canvas's place, read when it changes and not every frame. */
  let area: DOMRect | undefined, watched = false;
  const watching = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => { area = undefined; });
  scene.onDisposeObservable.addOnce(() => watching?.disconnect());

  let on = false;
  function turn(value: boolean) {
    if (value === on) return;
    on = value;
    if (on) model ??= createModel();
    stand.setEnabled(on);
    const targets = scene.customRenderTargets;
    if (on) targets.push(video);
    else targets.splice(targets.indexOf(video), 1);
    scene.activeCameras = on ? [main.camera, display] : [];
    scene.activeCamera = main.camera; // drawing with several cameras leaves another one active
  }

  function update(
    onPage: RadioOnPage | null, canvas: HTMLCanvasElement, dt: number,
    fov: Record<FovView, number>, quality: VideoQuality,
  ) {
    turn(!!onPage && onPage.at.width > 0);
    if (!on || !onPage) return;
    const { x, y, width } = onPage.at;
    if (!area) {
      if (!watched) watching?.observe(canvas); // once: observing again reports again
      watched = true;
      area = canvas.getBoundingClientRect();
    }
    const size = videoSize(width, quality);
    if (size.width !== video.getSize().width) video.resize(size);
    // Only on a change: setting it restarts the count, and the video would draw every frame.
    if (video.refreshRate !== QUALITY[quality].every) video.refreshRate = QUALITY[quality].every;
    // A drone's radio shows what its FPV camera sends; an airplane's, the onboard camera.
    rig.update(look()?.cockpit.fpv ? 'cockpit' : 'onboard', dt, fov);
    model?.pose(onPage.gimbals());
    // Viewports are fractions of the canvas, measured from its bottom-left corner; this one
    // reaches past the box, and past the window, as far as the radio does.
    const v = display.viewport, across = (2 * ASIDE * width) / place.width, high = (2 * ABOVE * width) / place.width;
    v.x = (x - across / 2 - area.left) / area.width;
    v.y = (area.bottom - y - high / 2) / area.height;
    v.width = across / area.width;
    v.height = high / area.height;
  }

  const view = { camera: rig.camera, aspect: 1 / RADIO_SHAPE };
  return { get view() { return on ? view : undefined; }, update, off: () => turn(false) };
}
