// What the pilot reads in immersive VR, where the page's HTML is not shown (docs/TRAINING.md,
// "dual view"): the flight readouts on a board below the view, an alert line over them (a
// crash, the flying zone) and a lesson's or race's cue over them, the menu over the paused flight
// or a finished lesson or race, a drone's OSD in its FPV view, and a lesson's step or a race's
// clock on a card to the left. Each is a canvas drawn into the scene, redrawn only when its
// text changes; the RC pilot's radio is a model with the telemetry on its screen
// (radioModel.ts). The remotes point at the menu: a laser from each, and the item it touches is the
// one picked.
//
// The boards sit on the headset's seat (cameras.ts, seat), not on the head: they stay put as
// the head turns, the readouts like an instrument panel; the radio and a lesson's card come along
// lazily (xrFollow.ts). One a remote points at and may carry (the grip) has a lit edge. They
// are drawn over the scene (their own rendering group), so a cockpit's walls never hide them,
// and scaled with the player (vrScale), so they keep their size and distance in the eyes.
import type { Ray } from '@babylonjs/core/Culling/ray';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { WebXRInputSource } from '@babylonjs/core/XR/webXRInputSource';
import { drawDroneOsd, type DroneOsdFrame } from '../ui/osd/droneOsd';
import { drawRemotes, drawRemotesSheet, drawSticks, type RemoteHand, type RemotePart, type RemoteView } from './xrRemotesDrawing';
import { createRemotePicture, type PictureBox } from './xrRemotePicture';
import type { FlightRow } from '../ui/osd/flightRows';
import { renderScene } from './frames';
import { createRadioModel } from './radioModel';
import { drawTelemetry, type VrRadio } from './xrRadio';
import { followHeading, followPoint, turned, turnTo, type Heading } from './xrFollow';
import { loadVrBoards, saveVrBoards, type VrBoardName, type VrBoardPlace } from '../platform/vrBoards';

/** The menu over the paused flight: its items, the one picked, and how to pick. */
export interface VrMenu {
  title: string;
  items: readonly string[];
  index: number;
  hint: string;
}

/** A line on the card, in its colour. */
export interface VrLine {
  text: string;
  tone: 'plain' | 'dim' | 'ok' | 'warn' | 'bad';
}

/**
 * A lesson's card (TrainingHud.vue on the flat screen, TrainingSummary.vue once done), or a
 * race's (osd/OsdRace.vue and RaceHud.vue, RaceSummary.vue once done).
 */
export interface VrCard {
  title: string;
  /** Under the title, dim: the step and the clock, the lap and gate. */
  sub: string;
  /** Large: the instruction, the race clock, or the result. */
  head: VrLine;
  lines: readonly VrLine[];
  /**
   * The big message ("Now left", TrainingHud.vue's banner), on a board of its own over the
   * aircraft: the card is then smaller, only the title and the remotes, and none without remotes.
   */
  banner?: VrLine;
  /** 0..1: the step's progress bar; none when undefined. */
  progress?: number;
  /** The remotes drawn beside the text, what to move lit; and their names. */
  remotes?: {
    cues: readonly VrRemoteCue[]; left: string; right: string;
    /** Flown with a gamepad or a radio: its two sticks drawn, not the remotes. */
    sticks?: boolean;
  };
  /** The player has not done what the remotes show: the card comes to the front of the view, and goes back after. */
  inFront?: boolean;
  /** Both remotes, each part labelled (the remotes' guide): drawn under the title, in place of the lines. */
  sheet?: { labels: Record<RemoteHand, Partial<Record<RemotePart, string>>>; titles: Record<RemoteHand, Record<RemoteView, string>> };
}

/**
 * Which way to move a remote's input (a lesson's control hint), shown on a drawing of the
 * remotes on the card: its stick's x (right +) or y (pulled back +, as the xr-standard
 * thumbstick reports) the way way says, or either way (0); or its trigger, pulled.
 */
export interface VrRemoteCue {
  hand: 'left' | 'right' | 'none';
  /** menu: the left remote's Menu button (pause). */
  input: 'x' | 'y' | 'trigger' | 'menu';
  way: 1 | -1 | 0;
}

/** The aircraft's direction from the head, in the boards' frame (rad: yaw as facing, pitch up +). */
export interface VrFocus { yaw: number; pitch: number }

export interface VrPanelsFrame {
  rows: readonly FlightRow[];
  /** A crash, the flying zone, a stall: over the readouts, orange. */
  alert?: string;
  /** A lesson's coaching cue (more throttle, pull up), a race's countdown: under the alert. */
  cue?: VrLine;
  /** A lesson or race, under way or finished. */
  card?: VrCard;
  /**
   * The remotes' guide (the first time in VR, or from the pause menu): a card in front of the
   * head, over the others, which hide.
   */
  guide?: VrCard;
  /** Shown while the flight is paused. */
  menu?: VrMenu;
  /** Good news (an achievement): the big message's board, above the menu, while it is given. */
  news?: VrLine;
  /** The RC pilot's transmitter (the Ground view, the radio switched on in the OSD). */
  radio?: VrRadio;
  /** 0..1: how dark the view is (a lesson's scene change or end, TrainingSnapshot.fade), boards and all; not a menu. */
  fade?: number;
  /** A lesson's result is up (its choices are the menu): it comes in softly. */
  result?: boolean;
  /**
   * A drone's OSD, as its goggles show it: over the whole view from the drone's camera, fixed
   * to that view as the OSD is to the goggles' picture. The readouts then show only an alert.
   */
  drone?: DroneOsdFrame;
}

/** Drawn after the scene, its depth cleared: never behind the cockpit or the scenery. */
const PANEL_GROUP = 2;
/** The fade, after the boards; before them while a menu is up (a lesson's result is one). */
const FADE_GROUP = 3, FADE_BEHIND_GROUP = 1;
/** A lesson's result comes in over this long, ms. */
const RESULT_IN = 350;
/** The headset's near clip at most this, m at the player's full size: nearer than the remotes in the hands. */
export const VR_NEAR = 0.15;
/** The fade's sphere, m: far outside the near plane, which cut a small one to a disc with the scene bright round it. */
const FADE_DIAMETER = VR_NEAR * 40;
/** Where the readouts sit from the seat, m at full size: low and ahead, tilted to the eyes; farther right the right eye's edge cuts them. */
const READOUTS_AT = new Vector3(0.34, -0.3, 0.5);
const READOUTS_TURN = Math.atan2(READOUTS_AT.x, READOUTS_AT.z), READOUTS_TILT = 0.5;
/**
 * The radio: as in the hands, low and ahead of the player, tilted up to the eyes; its screen redrawn at most this often, ms. It holds
 * still while the head turns or leans a little (rad, m), then comes in front again; carried elsewhere, it keeps that place
 * from the player's heading.
 * So low and flat that its antennas end below an aircraft parked before the pilot.
 */
const RADIO_AT = { at: [0, -0.47, 0.36], tilt: 1.25, yaw: 0 } as const, RADIO_EVERY = 50;
const RADIO_LAZY = { margin: 0.26, rest: 0.03, aim: 0 }, RADIO_LEAN = 0.15;
/** Its size against the real one, so its screen reads easily; and what of it a remote points at, m on the model: all but the antennas, its middle this high. */
const RADIO_SIZE = 1.25, RADIO_WIDTH = 0.19, RADIO_HEIGHT = 0.226, RADIO_MIDDLE = 0.113, RADIO_SCREEN_PX = 640;
/** A board carried less than this, m, was only touched: it is not kept there. */
const MOVED = 0.03;
/** The menu: this far ahead of the head when it opens, at eye height; or where the player carries it, from there. */
const MENU_AT = { at: [0, 0, 0.8], tilt: 0, yaw: 0 } as const;
/** The lit edge of a board that can be carried: this far out from it and this thick, m, its corners this round. */
const EDGE_OUT = 0.004, EDGE_THICK = 0.0016, EDGE_ROUND = 0.014;
/** The readouts change every frame (speed, height): redrawn at most this often, ms. */
const READOUTS_EVERY = 100;
/**
 * The drone's OSD: this far ahead of the camera and this wide, m at full size (about 55° of
 * the view, the middle of a goggles' picture, where Betaflight's OSD fills it), in the flat
 * OSD's landscape shape. Its horizon moves with every turn: redrawn at most this often, ms.
 */
const DRONE_OSD_AT = new Vector3(0, 0, 1);
const DRONE_OSD_WIDTH = 1.05, DRONE_OSD_SHAPE = 200 / 360;
const DRONE_OSD_EVERY = 50;
/**
 * The card (a lesson's step) follows the view lazily, as the pilot watches the aircraft and not
 * the card: this far from the head, this far below eye level (rad), a little left of where the
 * head faces; it stays put while the head turns less than CARD_MARGIN (rad) away, then glides
 * back (xrFollow.ts), by the aircraft at CARD_EASE per second (docs/TRAINING.md, "WebXR placement & comfort rules"). Once the
 * player has moved it (the grip), it stays where it was put, the next times in VR too. Its timer runs: redrawn at most
 * every CARD_EVERY ms.
 */
const CARD_DISTANCE = 0.6, CARD_DROP = 0.42, CARD_SIDE = -0.28, CARD_MARGIN = 0.45, CARD_EASE = 2.5;
const CARD_LAZY = { margin: CARD_MARGIN, rest: CARD_MARGIN, aim: CARD_MARGIN / 2 };
const CARD_EVERY = 100;
/** Beside the aircraft, the card and the big message hold still until it is this far (rad) from where they were placed by. */
const FOCUS_MARGIN = 0.14;
/**
 * By the aircraft (the comfort chase, docs/TRAINING.md "Card"): the card this far left of the
 * line to the aircraft and this far above it (rad), at CARD_BY_DISTANCE m, gliding after it at
 * CARD_EASE; the player watches the aircraft and reads beside it.
 */
const CARD_BY_SIDE = -0.4, CARD_BY_UP = 0.38, CARD_BY_DISTANCE = 0.8;
/**
 * The big message (docs/TRAINING.md, "Banner"), m at full size: this far away, centred over the
 * aircraft (BANNER_UP rad above it, beside the smaller card), or in a ground view this far above
 * eye level. It glides after the aircraft as the card does; elsewhere it stays put until the head
 * turns CARD_MARGIN away. Words BANNER_WORDS tall (2.7° there); it fades in and out in BANNER_FADE s.
 */
const BANNER_DISTANCE = 1.5, BANNER_UP = 0.4, BANNER_LEVEL_UP = 0.45, BANNER_WORDS = 0.07, BANNER_FADE = 0.25;
const BANNER_WIDTH = 0.86, BANNER_HEIGHT = 0.34, BANNER_PX = 1280;
/** The card, m wide at full size. */
const CARD_WIDTH = 0.4;
/** The card beside the big message: this size of itself, and further left. */
const CARD_SMALL = 0.8, CARD_SMALL_SIDE = -0.57;
/**
 * The card come to the front (VrCard.inFront), by the aircraft or where the player faces: right under what is
 * looked at, this far below it (rad), so the part to watch stays in sight; at CARD_FRONT_DISTANCE m, this size of
 * itself. There and back in CARD_FRONT_SECONDS.
 */
const CARD_FRONT_DOWN = 0.36, CARD_FRONT_DISTANCE = 0.7, CARD_FRONT_SIZE = 1.1, CARD_FRONT_SECONDS = 0.8;
/** The card keeps at least this much under its words for the remotes, px. */
const REMOTES_ROOM = 330;
/** The guide's words against the sheet's own: large enough to read at arm's length. */
const SHEET_WORDS = 1.6;
/** The remotes drawing's arrows glide once in this long, ms. */
const REMOTES_GLIDE = 900;
/** A remote's laser while the menu is open: this thick, and this long when it misses, m at full size. */
const LASER_WIDTH = 0.003, LASER_REACH = 1.5;
const ORANGE = '#ffb347', DIM = '#bcd', WHITE = '#fff', GREEN = '#7ef09a', RED = '#ff8080', BLUE = '#2f7de1';
const TONES: Record<VrLine['tone'], string> = { plain: WHITE, dim: DIM, ok: GREEN, warn: ORANGE, bad: RED };

/**
 * A canvas on a plane, drawn as px wide. dense: canvas pixels per drawn one, for a board of
 * small words seldom redrawn (each redraw uploads them all).
 */
function board(scene: Scene, name: string, width: number, height: number, px: number, parent: TransformNode, dense = 1) {
  const mesh = CreatePlane(name, { width, height }, scene);
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.renderingGroupId = PANEL_GROUP;
  const texture = new DynamicTexture(name, { width: px * dense, height: Math.round(px * dense * height / width) }, scene, true);
  texture.anisotropicFilteringLevel = 8; // the boards are seen tilted
  texture.hasAlpha = true;
  texture.update(); // blank: never sent, it counts as loading, and a board not shown yet keeps the whole scene from being ready
  const material = new StandardMaterial(name, scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.emissiveColor = Color3.White();
  material.disableLighting = true;
  material.backFaceCulling = false;
  material.freeze(); // never changed: only what is drawn on its texture
  mesh.material = material;
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const size = texture.getSize();
  ctx.scale(dense, dense);
  return { mesh, texture, ctx, width, height, w: size.width / dense, h: size.height / dense, dispose() { mesh.dispose(); texture.dispose(); material.dispose(); } };
}

function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(8, 14, 22, 0.78)';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 28);
  ctx.fill();
}

/** What a remote points at and carries: a board, or the radio. */
type Pointed = Pick<ReturnType<typeof board>, 'mesh' | 'width' | 'height'>;

/** The radio, on an unseen plane a remote points at; the model's front faces +z, the player looks along it. */
function radioBoard(scene: Scene, parent: TransformNode) {
  const width = RADIO_WIDTH * RADIO_SIZE, height = RADIO_HEIGHT * RADIO_SIZE;
  const mesh = CreatePlane('vr-radio', { width, height }, scene);
  mesh.parent = parent;
  mesh.isPickable = mesh.isVisible = false;
  const node = new TransformNode('vr-radio-model', scene);
  node.parent = mesh;
  node.rotation.y = Math.PI;
  node.scaling.setAll(RADIO_SIZE);
  node.position.y = -RADIO_MIDDLE * RADIO_SIZE;
  const w = RADIO_SCREEN_PX, h = Math.round(w * 0.06 / 0.108);
  const texture = new DynamicTexture('vr-radio-screen', { width: w, height: h }, scene, true);
  texture.anisotropicFilteringLevel = 8; // seen tilted
  texture.update(); // blank, as a board's
  const screen = { ctx: texture.getContext() as unknown as CanvasRenderingContext2D, texture, w, h };
  const { meshes, pose, dispose } = createRadioModel(scene, node, texture);
  for (const part of meshes) part.renderingGroupId = PANEL_GROUP;
  return { mesh, width, height, screen, pose, dispose() { dispose(); texture.dispose(); mesh.dispose(); } };
}

/** Text that fits width: shrunk, never under 60% of size. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, weight = 600) {
  let s = size;
  ctx.font = `${weight} ${s}px system-ui, sans-serif`;
  while (s > size * 0.6 && ctx.measureText(text).width > width) ctx.font = `${weight} ${--s}px system-ui, sans-serif`;
  ctx.fillText(text, x, y);
}

/** Wrapped onto lines of at most width; returns the lines. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** While a map is built: this far ahead of where the player looked on entering VR, at eye height, m at full size; and round it nothing but this colour. */
const LOADING_AHEAD = 1.5, LOADING_ROUND = new Color4(0.05, 0.08, 0.12, 1);
/** A board with these words, all there is to see while the scene is not whole: draw() in place of renderScene. */
export function createVrLoading(scene: Scene, seat: TransformNode, words: string) {
  const { mesh, texture, ctx, w, h, dispose } = board(scene, 'vr-loading', 0.8, 0.2, 1024, seat);
  backdrop(ctx, w, h);
  Object.assign(ctx, { fillStyle: WHITE, textAlign: 'center', textBaseline: 'middle' });
  fitText(ctx, words, w / 2, h / 2, w - 80, 84);
  texture.update();
  mesh.setEnabled(false);
  const only = { data: [mesh], length: 1 };
  return {
    draw(scale: number) {
      const { clearColor, getActiveMeshCandidates, renderTargetsEnabled } = scene;
      mesh.position.set(0, 0, LOADING_AHEAD * scale);
      mesh.scaling.setAll(scale);
      mesh.setEnabled(true);
      Object.assign(scene, { clearColor: LOADING_ROUND, getActiveMeshCandidates: () => only, renderTargetsEnabled: false }); // no shadows either
      try { renderScene(scene); } finally {
        Object.assign(scene, { clearColor, getActiveMeshCandidates, renderTargetsEnabled });
        mesh.setEnabled(false);
      }
    },
    dispose,
  };
}

/**
 * The panels on seat (the node the headset rides). update() each frame with what to show and
 * the player's scale; head: the headset camera's position and facing in the seat's space, for
 * placing the menu when it opens.
 */
export function createXrPanels(scene: Scene, seat: TransformNode) {
  const root = new TransformNode('vr-panels', scene);
  root.parent = seat;
  const readoutsAt = new TransformNode('vr-readouts', scene);
  readoutsAt.parent = root;
  const readouts = board(scene, 'vr-readouts', 0.34, 0.24, 768, readoutsAt);
  const radioAt = new TransformNode('vr-radio', scene);
  radioAt.parent = root;
  const radio = radioBoard(scene, radioAt);
  radio.mesh.setEnabled(false);
  let shownRadio = '', radioDrawnAt = -Infinity;
  const menuAt = new TransformNode('vr-menu', scene);
  menuAt.parent = root;
  const menu = board(scene, 'vr-menu', 0.54, 0.58, 768, menuAt, 2);
  menu.mesh.setEnabled(false);
  const droneAt = new TransformNode('vr-drone-osd', scene);
  droneAt.parent = root;
  droneAt.position.copyFrom(DRONE_OSD_AT);
  const drone = board(scene, 'vr-drone-osd', DRONE_OSD_WIDTH, DRONE_OSD_WIDTH * DRONE_OSD_SHAPE, 1024, droneAt);
  drone.mesh.setEnabled(false);
  let droneDrawnAt = -Infinity;
  const cardAt = new TransformNode('vr-card', scene);
  cardAt.parent = root;
  const card = board(scene, 'vr-card', CARD_WIDTH, 0.3, 1024, cardAt);
  const bannerAt = new TransformNode('vr-banner', scene);
  bannerAt.parent = root;
  const banner = board(scene, 'vr-banner', BANNER_WIDTH, BANNER_HEIGHT, BANNER_PX, bannerAt);
  banner.mesh.setEnabled(false);
  banner.mesh.visibility = 0;
  let shownBanner = '';
  let bannerYaw: number | null = null, bannerUp = 0;
  /** The aircraft's direction the boards are placed by. */
  let held: VrFocus | null = null;
  const guideAt = new TransformNode('vr-guide', scene);
  guideAt.parent = root;
  const guide = board(scene, 'vr-guide', 0.8, 0.68, 1024, guideAt, 2);
  guide.mesh.setEnabled(false);
  let shownGuide = '';
  // The scene change's fade: a black sphere round the head, drawn last, over the boards too.
  const fadeSphere = CreateSphere('vr-fade', { diameter: FADE_DIAMETER, segments: 8, sideOrientation: 1 /* back side, seen from inside */ }, scene);
  fadeSphere.parent = root;
  fadeSphere.isPickable = false;
  fadeSphere.renderingGroupId = FADE_GROUP;
  const fadeMaterial = new StandardMaterial('vr-fade', scene);
  fadeMaterial.disableLighting = true;
  fadeMaterial.diffuseColor = Color3.Black();
  fadeMaterial.specularColor = Color3.Black();
  fadeMaterial.emissiveColor = Color3.Black();
  fadeMaterial.disableDepthWrite = true;
  fadeSphere.material = fadeMaterial;
  fadeSphere.setEnabled(false);
  let resultAt: number | null = null;
  card.mesh.setEnabled(false);
  /** The remote to use, in 3D on the card, once its model is there; until then the flat drawing. */
  const picture = createRemotePicture(scene, card.mesh, PANEL_GROUP);
  const pictureBox: PictureBox = { x: 0, y: 0, w: 0.1, h: 0.1 };
  let shownCard = '', cardDrawnAt = -Infinity;
  /** Where the card faces from the head (rad), and whether the player has put it somewhere. */
  const cardFaces: Heading = { yaw: null };
  let cardPinned = false, steppedAt = performance.now();
  let cardUp: number | null = null;
  /** The heading and the head's place the radio is held by, and those the menu opened by. */
  const radioFaces: Heading = { yaw: null }, radioFrom = Vector3.Zero();
  let menuFaces = 0;
  const menuFrom = Vector3.Zero();

  /** Where the menu's items are on its canvas, px: the first's top, each one's height. */
  const menuRows = { top: 0, height: 1, count: 0 };
  const laserMaterial = new StandardMaterial('vr-laser', scene);
  laserMaterial.emissiveColor = new Color3(0.55, 0.8, 1);
  laserMaterial.disableLighting = true;
  laserMaterial.alpha = 0.8;
  laserMaterial.freeze(); // never changed
  /** The lit edge's amber, as what a lesson lights: it shows on the sky and on the ground. */
  const edgeMaterial = new StandardMaterial('vr-edge', scene);
  edgeMaterial.emissiveColor = Color3.FromHexString('#ffaa44');
  edgeMaterial.disableLighting = true;
  edgeMaterial.freeze(); // never changed
  const lasers: Mesh[] = [];
  function laser(i: number) {
    if (!lasers[i]) {
      const mesh = CreateBox(`vr-laser-${i}`, { size: 1 }, scene);
      mesh.isPickable = false;
      mesh.renderingGroupId = PANEL_GROUP;
      mesh.material = laserMaterial;
      lasers[i] = mesh;
    }
    return lasers[i];
  }
  const laserEnd = new Vector3();

  /** Ray i's laser, length long (m in the world). */
  function beam(ray: Ray, i: number, length: number, scale: number) {
    ray.origin.addToRef(ray.direction.scale(length), laserEnd);
    const mesh = laser(i);
    mesh.setEnabled(true);
    Vector3.CenterToRef(ray.origin, laserEnd, mesh.position);
    mesh.lookAt(laserEnd);
    mesh.scaling.set(LASER_WIDTH * scale, LASER_WIDTH * scale, length);
  }

  /** The menu item ray touches, or null; shows its laser to the menu or into the distance. */
  function point(ray: Ray, i: number, scale: number): number | null {
    const hit = ray.intersectsMesh(menu.mesh);
    const uv = hit.hit ? hit.getTextureCoordinates() : null;
    beam(ray, i, hit.hit ? hit.distance : LASER_REACH * scale, scale);
    if (!uv) return null;
    const row = Math.floor(((1 - uv.y) * menu.h - menuRows.top) / menuRows.height);
    return row >= 0 && row < menuRows.count ? row : null;
  }

  let shownReadouts = '', shownMenu = '', drawnAt = -Infinity;
  let menuOpen = false;
  let lastAlert: string | undefined;

  function drawReadouts(rows: readonly FlightRow[], alert: string | undefined, cue: VrLine | undefined) {
    const { ctx, w, h } = readouts;
    backdrop(ctx, w, h);
    const pad = 36;
    let y = pad;
    for (const line of [alert && { text: alert, tone: 'warn' as const }, cue]) {
      if (!line) continue;
      ctx.fillStyle = TONES[line.tone];
      ctx.font = '700 40px system-ui, sans-serif';
      for (const text of wrap(ctx, line.text, w - 2 * pad).slice(0, 2)) {
        y += 44;
        ctx.fillText(text, pad, y);
      }
      y += 16;
    }
    const lineHeight = Math.min(64, (h - y - pad) / Math.max(1, rows.length));
    const font = Math.round(lineHeight * 0.78);
    ctx.textBaseline = 'alphabetic';
    for (const row of rows) {
      y += lineHeight;
      ctx.textAlign = 'left';
      ctx.fillStyle = DIM;
      ctx.font = `400 ${font}px system-ui, sans-serif`;
      ctx.fillText(row.label, pad, y);
      // The value from the right, parts and their units in turn.
      ctx.textAlign = 'right';
      let x = w - pad;
      for (const part of [...row.parts].reverse()) {
        if (part.unit) {
          ctx.fillStyle = row.warn ? ORANGE : DIM;
          ctx.font = `400 ${Math.round(font * 0.75)}px system-ui, sans-serif`;
          ctx.fillText(part.unit, x, y);
          x -= ctx.measureText(part.unit).width + font * 0.25;
        }
        ctx.fillStyle = row.warn ? ORANGE : WHITE;
        ctx.font = `600 ${font}px system-ui, sans-serif`;
        ctx.fillText(part.text, x, y);
        x -= ctx.measureText(part.text).width + font * 0.35;
      }
    }
    ctx.textAlign = 'left';
    readouts.texture.update();
  }

  function drawMenu(m: VrMenu) {
    const { ctx, w, h } = menu;
    backdrop(ctx, w, h);
    const pad = 44;
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    fitText(ctx, m.title, pad, pad + 48, w - 2 * pad, 52, 700);
    const top = pad + 80, hintRoom = 70;
    const item = Math.min(84, (h - top - hintRoom - pad) / Math.max(1, m.items.length));
    Object.assign(menuRows, { top, height: item, count: m.items.length });
    m.items.forEach((label, i) => {
      const y = top + i * item;
      if (i === m.index) {
        ctx.fillStyle = BLUE;
        ctx.beginPath();
        ctx.roundRect(pad - 12, y + 6, w - 2 * pad + 24, item - 12, 16);
        ctx.fill();
      }
      ctx.fillStyle = WHITE;
      fitText(ctx, label, pad + 8, y + item * 0.66, w - 2 * pad - 16, Math.round(item * 0.5), i === m.index ? 700 : 500);
    });
    ctx.fillStyle = DIM;
    ctx.font = '400 28px system-ui, sans-serif';
    wrap(ctx, m.hint, w - 2 * pad).slice(0, 2).forEach((line, i) => ctx.fillText(line, pad, h - pad - 36 + i * 34));
    menu.texture.update();
  }

  /** Room on the card for the 3D remotes, and under it which they are. */
  function drawPictureName(remotes: NonNullable<VrCard['remotes']>, x: number, y: number, width: number, height: number) {
    const { ctx, w, h } = card, m = CARD_WIDTH / w, name = 46;
    Object.assign(pictureBox, { x: (x + width / 2 - w / 2) * m, y: (h / 2 - y - (height - name) / 2) * m, w: width * m, h: (height - name) * m });
    const hands = (['left', 'right'] as const).filter((hand) => remotes.cues.some((c) => c.hand === hand));
    ctx.fillStyle = DIM;
    ctx.font = '600 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    hands.forEach((hand, i) => ctx.fillText(remotes[hand], x + width * (hands.length > 1 ? 0.35 + 0.3 * i : 0.5), y + height - 10));
    ctx.textAlign = 'left';
  }

  function drawCard(l: VrCard, on = card, solid = false) {
    const { ctx, w, h } = on;
    backdrop(ctx, w, h);
    if (l.sheet) {
      drawSheetCard(l, on);
      return;
    }
    // The remotes, when shown, take the card under the words, its whole width.
    const pad = 44, width = w - 2 * pad;
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    fitText(ctx, l.title, pad, pad + 44, width, 46, 700);
    ctx.fillStyle = DIM;
    fitText(ctx, l.sub, pad, pad + 90, width, 32, 400);
    let y = pad + 110;
    ctx.fillStyle = TONES[l.head.tone];
    ctx.font = '700 54px system-ui, sans-serif';
    // With a banner no words here: the remotes under the title, clear of their arrows.
    if (!l.banner) for (const text of wrap(ctx, l.head.text, width).slice(0, l.remotes ? 2 : 3)) {
      y += 62;
      ctx.fillText(text, pad, y);
    }
    y += 12;
    const barRoom = l.progress === undefined ? 0 : 50;
    const textEnd = h - pad - barRoom - (l.remotes ? REMOTES_ROOM : 0);
    ctx.font = '500 38px system-ui, sans-serif';
    for (const line of l.lines) {
      ctx.fillStyle = TONES[line.tone];
      for (const text of wrap(ctx, line.text, width).slice(0, 2)) {
        if (y + 48 > textEnd) break;
        y += 48;
        ctx.fillText(text, pad, y);
      }
    }
    if (l.remotes) {
      const from = y + 16, to = h - pad - barRoom;
      if (solid) drawPictureName(l.remotes, pad, from, width, to - from);
      else (l.remotes.sticks ? drawSticks : drawRemotes)(ctx, pad, from, width, to - from, l.remotes.cues, (performance.now() % REMOTES_GLIDE) / REMOTES_GLIDE, l.remotes);
    }
    if (l.progress !== undefined) {
      const top = h - pad - 24;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.roundRect(pad, top, w - 2 * pad, 20, 10);
      ctx.fill();
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.roundRect(pad, top, Math.max(20, (w - 2 * pad) * Math.min(1, l.progress)), 20, 10);
      ctx.fill();
    }
    on.texture.update();
  }

  function drawBanner(line: VrLine) {
    const { ctx, w, h } = banner;
    const font = Math.round(BANNER_WORDS / BANNER_WIDTH * BANNER_PX), step = font * 1.15, pad = 40;
    ctx.clearRect(0, 0, w, h);
    ctx.font = `700 ${font}px system-ui, sans-serif`;
    let lines = wrap(ctx, line.text, w - 2 * pad).slice(0, 4);
    // Lines of about the same length, no word alone on the last: as narrow as so many lines allow.
    for (let room = w - 2 * pad - 20; lines.length > 1 && room > w / 3; room -= 20) {
      const narrower = wrap(ctx, line.text, room);
      if (narrower.length > lines.length) break;
      lines = narrower;
    }
    // Four lines do not fit at full size.
    const shrink = Math.min(1, (h - pad) / (lines.length * step));
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(shrink, shrink);
    const wide = Math.max(...lines.map((text) => ctx.measureText(text).width)) + 2 * pad, tall = lines.length * step + pad * 0.8;
    ctx.fillStyle = 'rgba(16, 20, 26, 0.6)';
    ctx.beginPath();
    ctx.roundRect(-wide / 2, -tall / 2, wide, tall, 32);
    ctx.fill();
    ctx.fillStyle = TONES[line.tone];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((text, i) => ctx.fillText(text, 0, (i - (lines.length - 1) / 2) * step + font * 0.04));
    ctx.restore();
    banner.texture.update();
  }

  /**
   * The aircraft's direction for the boards by it: words that follow every move of it are hard
   * to read, so it stays the same until the aircraft is FOCUS_MARGIN away, then catches up.
   */
  function hold(focus: VrFocus | undefined, dt: number): VrFocus | undefined {
    if (!focus) { held = null; return undefined; }
    held ??= { ...focus };
    const yaw = Math.atan2(Math.sin(focus.yaw - held.yaw), Math.cos(focus.yaw - held.yaw)), pitch = focus.pitch - held.pitch;
    const off = Math.hypot(yaw, pitch);
    if (off > FOCUS_MARGIN) {
      const part = (1 - FOCUS_MARGIN * 0.5 / off) * Math.min(1, CARD_EASE * dt);
      held.yaw += yaw * part;
      held.pitch += pitch * part;
    }
    return held;
  }

  /** The big message: drawn when it changes, faded, kept over the aircraft or where the head looked. */
  function stepBanner(line: VrLine | undefined, head: Vector3, facing: number, scale: number, dt: number, focus?: VrFocus) {
    const { mesh } = banner;
    const key = line?.text ? JSON.stringify(line) : '';
    if (key && key !== shownBanner) {
      shownBanner = key;
      mesh.visibility = 0;
      drawBanner(line!);
    }
    mesh.visibility = Math.min(1, Math.max(0, mesh.visibility + (key ? dt : -dt) / BANNER_FADE));
    const shown = !!key || mesh.visibility > 0;
    if (mesh.isEnabled(false) !== shown) mesh.setEnabled(shown);
    if (!shown) {
      shownBanner = '';
      bannerYaw = null;
      return;
    }
    const yawTo = focus?.yaw ?? facing, upTo = focus ? focus.pitch + BANNER_UP : BANNER_LEVEL_UP;
    if (bannerYaw === null) { bannerYaw = yawTo; bannerUp = upTo; }
    const off = Math.atan2(Math.sin(yawTo - bannerYaw), Math.cos(yawTo - bannerYaw));
    const ease = Math.min(1, CARD_EASE * dt);
    if (focus || Math.abs(off) > CARD_MARGIN) bannerYaw += off * ease;
    bannerUp += (upTo - bannerUp) * ease;
    const level = Math.cos(bannerUp) * BANNER_DISTANCE;
    bannerAt.position.set(
      head.x / scale + Math.sin(bannerYaw) * level, head.y / scale + Math.sin(bannerUp) * BANNER_DISTANCE, head.z / scale + Math.cos(bannerYaw) * level,
    );
    bannerAt.rotation.set(-bannerUp, bannerYaw, 0);
  }

  /** The remotes' guide: the title, the remotes' sheet, and the head (how to go on) under it. */
  function drawSheetCard(l: VrCard, on: typeof card) {
    const { ctx, w, h } = on;
    const pad = 36, top = pad + 64, bottom = h - pad - 56;
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    fitText(ctx, l.title, pad, pad + 44, w - 2 * pad, 46, 700);
    // The sheet keeps its shape (1200 by 840), centred in the room.
    const room = Math.min(w - 2 * pad, (bottom - top) * 1200 / 840);
    const sw = room, sh = room * 840 / 1200;
    ctx.save();
    ctx.translate((w - sw) / 2, top + (bottom - top - sh) / 2);
    ctx.scale(sw / 1200, sh / 840);
    const none = new Set<RemotePart>();
    drawRemotesSheet(ctx, 1200, 840, l.sheet!.labels, { left: none, right: none }, l.sheet!.titles, SHEET_WORDS);
    ctx.restore();
    ctx.fillStyle = TONES[l.head.tone];
    ctx.textAlign = 'center';
    fitText(ctx, l.head.text, w / 2, h - pad - 12, w - 2 * pad, 40, 700);
    ctx.textAlign = 'left';
    on.texture.update();
  }

  /**
   * Moving a board: a remote pointed at it and its grip held carries it at the same distance,
   * turned to the head. While a grip is held its laser shows, to aim. Let go, its place is kept
   * for the next times in VR (platform/vrBoards.ts).
   */
  let drag: { name: VrBoardName; board: Pointed; node: TransformNode; ray: number; distance: number; from: Vector3 } | null = null;
  let gripsWere: readonly boolean[] = [];
  const toRoot = new Matrix(), carried = new Vector3();
  const movable = [
    { name: 'readouts', board: readouts, node: readoutsAt }, { name: 'card', board: card, node: cardAt }, { name: 'radio', board: radio, node: radioAt },
    { name: 'menu', board: menu, node: menuAt },
  ] as const;
  /** Each board's lit edge, made when it is first pointed at. */
  const edges: Partial<Record<VrBoardName, Mesh>> = {};
  function edgeOf(name: VrBoardName, { mesh, width, height }: Pointed): Mesh {
    if (edges[name]) return edges[name];
    const x = width / 2 + EDGE_OUT - EDGE_ROUND, y = height / 2 + EDGE_OUT - EDGE_ROUND, path: Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      // Six steps round each corner; the straight sides come between them.
      const corner = Math.floor(Math.min(i, 23) / 6), angle = (corner + (i === 24 ? 1 : (i % 6) / 5)) * Math.PI / 2;
      path.push(new Vector3((corner === 0 || corner === 3 ? x : -x) + Math.cos(angle) * EDGE_ROUND, (corner < 2 ? y : -y) + Math.sin(angle) * EDGE_ROUND, 0));
    }
    path[24] = path[0].clone();
    const edge = CreateTube('vr-edge', { path, radius: EDGE_THICK, tessellation: 6 }, scene);
    edge.parent = mesh;
    edge.isPickable = false;
    edge.renderingGroupId = PANEL_GROUP;
    edge.material = edgeMaterial;
    return edges[name] = edge;
  }
  /** Which boards the remotes point at: their edges lit. */
  function lightEdges(on: ReadonlySet<VrBoardName>) {
    for (const { name, board: b } of movable) {
      if (on.has(name)) edgeOf(name, b).setEnabled(true);
      else edges[name]?.setEnabled(false);
    }
  }
  /** The place, given from someone at from facing yaw. */
  function put(node: TransformNode, { at, tilt, yaw }: Pick<VrBoardPlace, 'tilt' | 'yaw'> & { at: readonly [number, number, number] }, from: Vector3, facing: number) {
    const [x, y, z] = turned(facing, at);
    node.position.set(from.x + x, from.y + y, from.z + z);
    node.rotation.set(tilt, facing + yaw, 0);
  }
  const places = loadVrBoards();
  /** Every board where the player put it, or at its own place; the card then follows the view. */
  function placeBoards() {
    readoutsAt.position.copyFrom(READOUTS_AT);
    readoutsAt.rotation.set(READOUTS_TILT, READOUTS_TURN, 0);
    if (places.readouts) put(readoutsAt, places.readouts, Vector3.ZeroReadOnly, 0);
    if (places.card) put(cardAt, places.card, Vector3.ZeroReadOnly, 0);
    cardPinned = !!places.card;
    cardFaces.yaw = cardUp = null;
  }
  placeBoards();
  function letGo() {
    if (!drag) return;
    const { name, node, from } = drag;
    drag = null;
    if (Vector3.Distance(from, node.position) >= MOVED) {
      // The radio's and the menu's go by where the player faces.
      const [origin, yaw] = name === 'radio' ? [radioFrom, radioFaces.yaw ?? 0] as const : name === 'menu' ? [menuFrom, menuFaces] as const : [Vector3.ZeroReadOnly, 0] as const;
      const { x, y, z } = node.position.subtract(origin);
      places[name] = { at: turned(-yaw, [x, y, z]), tilt: node.rotation.x, yaw: turnTo(yaw, node.rotation.y) };
      saveVrBoards(places);
    }
    cardPinned = !!places.card;
  }
  function carry(rays: readonly Ray[], grips: readonly boolean[], head: Vector3, scale: number): Set<number> {
    const aiming = new Set<number>(), lit = new Set<VrBoardName>();
    if (drag && (!grips[drag.ray] || !drag.board.mesh.isEnabled(false))) letGo();
    rays.forEach((ray, i) => {
      if (drag?.ray === i) {
        aiming.add(i);
        beam(ray, i, drag.distance, scale);
        return;
      }
      let at: { name: VrBoardName; board: Pointed; node: TransformNode } | undefined, distance = Infinity;
      for (const one of movable) {
        if (!one.board.mesh.isEnabled(false)) continue;
        const hit = ray.intersectsMesh(one.board.mesh);
        if (hit.hit && hit.distance < distance) { at = one; distance = hit.distance; }
      }
      if (at && !drag) lit.add(at.name);
      if (!grips[i]) return;
      aiming.add(i);
      if (at && !drag && !gripsWere[i]) {
        drag = { ...at, ray: i, distance, from: at.node.position.clone() };
        if (at.node === cardAt) {
          cardPinned = true;
          ahead = 0; // from the hand now, not back to where it came forward from
        }
      }
      beam(ray, i, at ? distance : LASER_REACH * scale, scale);
    });
    gripsWere = grips;
    if (drag) { lit.clear(); lit.add(drag.name); }
    lightEdges(lit);
    if (!drag) return aiming;
    const ray = rays[drag.ray];
    ray.origin.addToRef(ray.direction.scale(drag.distance), carried);
    root.computeWorldMatrix(true).invertToRef(toRoot);
    Vector3.TransformCoordinatesToRef(carried, toRoot, carried);
    drag.node.position.copyFrom(carried);
    const tilt = drag.node.rotation.x;
    drag.node.rotation.set(tilt, Math.atan2(carried.x - head.x / scale, carried.z - head.z / scale), 0);
    return aiming;
  }

  /**
   * The card low in the view, a little left, catching up with the head lazily; or, given the
   * aircraft's direction from the head (focus), up and left of it.
   */
  function follow(head: Vector3, facing: number, scale: number, dt: number, small: boolean, focus?: VrFocus) {
    if (cardPinned) return;
    if (focus) {
      const ease = Math.min(1, CARD_EASE * dt);
      const yawTo = focus.yaw + (small ? CARD_SMALL_SIDE : CARD_BY_SIDE), upTo = focus.pitch + CARD_BY_UP;
      cardFaces.yaw ??= yawTo;
      cardUp ??= upTo;
      const cardYaw = cardFaces.yaw += turnTo(cardFaces.yaw, yawTo) * ease;
      cardUp += (upTo - cardUp) * ease;
      const level = Math.cos(cardUp) * CARD_BY_DISTANCE;
      cardAt.position.set(
        head.x / scale + Math.sin(cardYaw) * level, head.y / scale + Math.sin(cardUp) * CARD_BY_DISTANCE, head.z / scale + Math.cos(cardYaw) * level,
      );
      cardAt.rotation.set(-cardUp, cardYaw, 0);
      return;
    }
    cardUp = null;
    const yaw = followHeading(cardFaces, facing, dt, CARD_LAZY) + CARD_SIDE;
    const level = Math.cos(CARD_DROP) * CARD_DISTANCE;
    cardAt.position.set(
      head.x / scale + Math.sin(yaw) * level, head.y / scale - Math.sin(CARD_DROP) * CARD_DISTANCE, head.z / scale + Math.cos(yaw) * level,
    );
    cardAt.rotation.set(CARD_DROP, yaw, 0);
  }

  /** How far the card has come to the front (0..1), and the place it left, to go back to. */
  let ahead = 0;
  const homeAt = new Vector3(), homeTurn = new Vector3(), frontAt = new Vector3();
  const frontFaces: Heading = { yaw: null };
  /** Call before the card is placed: back where follow() or the player's hand left it. */
  function goHome() {
    if (ahead === 0) return;
    cardAt.position.copyFrom(homeAt);
    cardAt.rotation.copyFrom(homeTurn);
  }
  /** Then on from there to the front of the view, as far as it has come; carried by the player, it stays in the hand. */
  function comeForward(wanted: boolean, head: Vector3, facing: number, scale: number, dt: number, size: number, focus?: VrFocus) {
    const step = dt / CARD_FRONT_SECONDS;
    ahead = drag?.node === cardAt ? 0 : Math.min(1, Math.max(0, ahead + (wanted ? step : -step)));
    const way = ahead * ahead * (3 - 2 * ahead);
    // Faster than it ever grows on its way: only a card taken in the hand while in front is held to it.
    const was = cardAt.scaling.x, most = step * 2 * (CARD_FRONT_SIZE - CARD_SMALL);
    cardAt.scaling.setAll(was + Math.min(most, Math.max(-most, size + (CARD_FRONT_SIZE - size) * way - was)));
    if (ahead === 0) {
      frontFaces.yaw = null;
      return;
    }
    homeAt.copyFrom(cardAt.position);
    homeTurn.copyFrom(cardAt.rotation);
    const yaw = focus?.yaw ?? followHeading(frontFaces, facing, dt, CARD_LAZY), up = (focus?.pitch ?? 0) - CARD_FRONT_DOWN;
    const level = Math.cos(up) * CARD_FRONT_DISTANCE;
    frontAt.set(head.x / scale + Math.sin(yaw) * level, head.y / scale + Math.sin(up) * CARD_FRONT_DISTANCE, head.z / scale + Math.cos(yaw) * level);
    Vector3.LerpToRef(homeAt, frontAt, way, cardAt.position);
    cardAt.rotation.set(homeTurn.x + (-up - homeTurn.x) * way, homeTurn.y + turnTo(homeTurn.y, yaw) * way, 0);
  }

  const headAt = new Vector3();
  /** The radio before the player, coming along lazily; not while it is carried. */
  function holdRadio(head: Vector3, facing: number, scale: number, dt: number) {
    if (drag?.name === 'radio') return;
    head.scaleToRef(1 / scale, headAt);
    followPoint(radioFrom, headAt, dt, RADIO_LEAN);
    put(radioAt, places.radio ?? RADIO_AT, radioFrom, followHeading(radioFaces, facing, dt, RADIO_LAZY));
  }

  /** The menu as it opens: before the head, level, facing it, or where the player put it from there. */
  function placeMenu(head: Vector3, facing: number, scale: number) {
    head.scaleToRef(1 / scale, menuFrom);
    menuFaces = facing;
    put(menuAt, places.menu ?? MENU_AT, menuFrom, facing);
  }

  return {
    /**
     * rays: the remotes' pointing, in the world (direction of length 1). Returns the menu item
     * one of them touches, or null.
     */
    update(
      frame: VrPanelsFrame, scale: number, head: Vector3, facing: number, rays: readonly Ray[] = [],
      grips: readonly boolean[] = [],
      focus?: VrFocus, remotes: readonly WebXRInputSource[] = [],
    ): number | null {
      if (root.scaling.x !== scale) root.scaling.setAll(scale);
      const now = performance.now();
      const dt = Math.min(0.1, (now - steppedAt) / 1000);
      steppedAt = now;
      const asked = frame.card?.remotes;
      const cues = asked && !asked.sticks ? asked.cues : [];
      const solid = cues.length > 0 && picture.ready(remotes, cues);
      // An alert's first frame shows at once; numbers moving wait their turn.
      const due = now - drawnAt >= READOUTS_EVERY || frame.alert !== lastAlert;
      const readoutsKey = due ? JSON.stringify([frame.rows, frame.alert, frame.cue]) : shownReadouts;
      if (readoutsKey !== shownReadouts) {
        shownReadouts = readoutsKey;
        drawnAt = now;
        lastAlert = frame.alert;
        drawReadouts(frame.rows, frame.alert, frame.cue);
      }
      const dark = frame.fade ?? 0;
      fadeSphere.setEnabled(dark > 0);
      if (dark > 0) {
        fadeSphere.position.copyFrom(head);
        fadeMaterial.alpha = dark;
        fadeSphere.renderingGroupId = frame.menu ? FADE_BEHIND_GROUP : FADE_GROUP;
      }
      resultAt = frame.result ? resultAt ?? now : null;
      card.mesh.visibility = menu.mesh.visibility = resultAt === null ? 1 : Math.min(1, (now - resultAt) / RESULT_IN);
      const guiding = !!frame.guide;
      if (guiding && !guide.mesh.isEnabled(false)) put(guideAt, MENU_AT, head.scale(1 / scale), facing);
      if (guide.mesh.isEnabled(false) !== guiding) guide.mesh.setEnabled(guiding);
      if (frame.guide) {
        const guideKey = JSON.stringify(frame.guide);
        if (guideKey !== shownGuide) {
          shownGuide = guideKey;
          drawCard(frame.guide, guide);
        }
        // Only the guide: the rest would show through it, the menu it was opened from too.
        for (const b of [readouts, card, drone, menu, radio, banner]) b.mesh.setEnabled(false);
        menuOpen = false;
        lasers.forEach((mesh) => mesh.setEnabled(false));
        return null;
      }
      const open = !!frame.menu;
      if (open && !menuOpen) placeMenu(head, facing, scale);
      if (open !== menuOpen) {
        menuOpen = open;
        menu.mesh.setEnabled(open);
      }
      // Nothing to read: no board.
      const readable = !open && (frame.rows.length > 0 || !!frame.alert || !!frame.cue);
      if (readouts.mesh.isEnabled(false) !== readable) readouts.mesh.setEnabled(readable);
      const holding = !open && !!frame.radio;
      if (radio.mesh.isEnabled(false) !== holding) {
        radio.mesh.setEnabled(holding);
        if (Math.abs(turnTo(radioFaces.yaw ?? 0, facing)) > RADIO_LAZY.margin) radioFaces.yaw = null; // turned meanwhile: in front at once
      }
      if (holding) {
        holdRadio(head, facing, scale, dt);
        radio.pose(frame.radio!.gimbals);
      }
      if (holding && now - radioDrawnAt >= RADIO_EVERY) {
        radioDrawnAt = now;
        const { lines } = frame.radio!, key = lines.join('\n');
        if (key !== shownRadio) {
          shownRadio = key;
          drawTelemetry(radio.screen.ctx, radio.screen.w, radio.screen.h, lines);
          radio.screen.texture.update();
        }
      }
      const goggles = !open && !!frame.drone;
      if (drone.mesh.isEnabled(false) !== goggles) drone.mesh.setEnabled(goggles);
      if (goggles && now - droneDrawnAt >= DRONE_OSD_EVERY) {
        droneDrawnAt = now;
        drawDroneOsd(drone.ctx, drone.w, drone.h, frame.drone!);
        drone.texture.update();
      }
      const by = hold(focus, dt);
      stepBanner(frame.news ?? (open ? undefined : frame.card?.banner), head, facing, scale, dt, frame.news ? undefined : by);
      const small = !!frame.card?.banner;
      const coached = !!frame.card && (!small || !!frame.card.remotes);
      const size = small ? CARD_SMALL : 1;
      if (card.mesh.isEnabled(false) !== coached) {
        card.mesh.setEnabled(coached);
        cardAt.scaling.setAll(size);
      }
      // With a menu up (a lesson's end) the card holds still, as the menu does, so they never cross.
      if (coached && !open) {
        goHome();
        follow(head, facing, scale, dt, small, by);
        comeForward(!!frame.card?.inFront, head, facing, scale, dt, size, by);
      } else if (!coached) {
        goHome(); // a step done takes the card away: the next one's is in its own place
        ahead = 0;
      }
      if (coached && frame.card && now - cardDrawnAt >= CARD_EVERY) {
        const cardKey = JSON.stringify([frame.card, solid]);
        // The flat remotes' arrows glide: redrawn as often as the card may be.
        if (cardKey !== shownCard || (!solid && frame.card.remotes?.cues.length)) {
          shownCard = cardKey;
          cardDrawnAt = now;
          drawCard(frame.card, card, solid);
        }
      }
      if (coached) picture.update(remotes, solid ? cues : [], pictureBox);
      let pointed: number | null = null;
      if (frame.menu) {
        const menuKey = JSON.stringify(frame.menu);
        if (menuKey !== shownMenu) {
          shownMenu = menuKey;
          drawMenu(frame.menu);
        }
        menu.mesh.computeWorldMatrix(true);
        // Not the one carrying a board: it chooses nothing meanwhile.
        rays.forEach((ray, i) => { if (drag?.ray !== i) pointed = point(ray, i, scale) ?? pointed; });
      }
      const aiming = carry(rays, grips, head, scale);
      lasers.forEach((mesh, i) => { if (i >= rays.length || (!frame.menu && !aiming.has(i))) mesh.setEnabled(false); });
      return pointed;
    },
    /** The remotes drawn in 3D on the card, for xrGlow.ts to light. */
    remoteModels: () => picture.models(),
    /** The ray (a remote) carrying a board, or null. */
    carrying: () => drag?.ray ?? null,
    /** Whether the player has moved any board. */
    moved: () => Object.keys(places).length > 0,
    /** Every board back to its own place, and none kept. */
    putBack() {
      drag = null;
      for (const { name } of movable) delete places[name];
      saveVrBoards(places);
      placeBoards();
    },
    dispose() {
      letGo(); // left VR with a board in hand
      readouts.dispose();
      radio.dispose();
      menu.dispose();
      drone.dispose();
      picture.dispose(); // before the card it is on
      card.dispose();
      banner.dispose();
      guide.dispose();
      fadeSphere.dispose();
      fadeMaterial.dispose();
      for (const beam of lasers) beam.dispose();
      for (const edge of Object.values(edges)) edge.dispose(false);
      laserMaterial.dispose();
      edgeMaterial.dispose();
      root.dispose();
    },
  };
}

export type XrPanels = ReturnType<typeof createXrPanels>;
