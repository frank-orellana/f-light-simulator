// What the pilot reads in immersive VR, where the page's HTML is not shown (docs/TRAINING.md,
// "dual view"): the flight readouts on a board below the view, an alert line over them (a
// crash, the flying zone) and a lesson's or race's cue over them, the menu over the paused flight
// or a finished lesson or race, a drone's OSD in its FPV view, and a lesson's step or a race's
// clock on a card to the left. Each is a canvas drawn into the scene, redrawn only when its
// text changes. The remotes point at the menu: a laser from each, and the item it touches is the
// one picked. In a lesson, an arrow over a remote's stick shows which way to move it.
//
// The boards sit on the headset's seat (cameras.ts, seat), not on the head: they stay put as
// the head turns, the readouts like a radio's screen in the hands or an instrument panel. They
// are drawn over the scene (their own rendering group), so a cockpit's walls never hide them,
// and scaled with the player (vrScale), so they keep their size and distance in the eyes.
import type { Ray } from '@babylonjs/core/Culling/ray';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { drawDroneOsd, type DroneOsdFrame } from '../ui/osd/droneOsd';
import type { FlightRow } from '../ui/osd/flightRows';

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
  /** 0..1: the step's progress bar; none when undefined. */
  progress?: number;
}

/**
 * Which way to move a remote's stick (a lesson's control hint): its x (right +) or y (pulled
 * back +, as the xr-standard thumbstick reports) the way way says, or either way (0).
 */
export interface VrStickCue {
  hand: 'left' | 'right' | 'none';
  axis: 'x' | 'y';
  way: 1 | -1 | 0;
}

/** A remote where the scene sees it: its stick's top, in the world. */
export interface VrRemoteAt {
  hand: 'left' | 'right' | 'none';
  at: Vector3;
}

export interface VrPanelsFrame {
  rows: readonly FlightRow[];
  /** A crash, the flying zone, a stall: over the readouts, orange. */
  alert?: string;
  /** A lesson's coaching cue (more throttle, pull up), a race's countdown: under the alert. */
  cue?: VrLine;
  /** A lesson or race, under way or finished. */
  card?: VrCard;
  /** Arrows over the remotes' sticks. */
  sticks?: readonly VrStickCue[];
  /** Shown while the flight is paused. */
  menu?: VrMenu;
  /**
   * A drone's OSD, as its goggles show it: over the whole view from the drone's camera, fixed
   * to that view as the OSD is to the goggles' picture. The readouts then show only an alert.
   */
  drone?: DroneOsdFrame;
}

/** Drawn after the scene, its depth cleared: never behind the cockpit or the scenery. */
const PANEL_GROUP = 2;
/** Where the readouts sit from the seat, m at full size: low and ahead, tilted to the eyes. */
const READOUTS_AT = new Vector3(0, -0.3, 0.55);
const READOUTS_TILT = 0.55;
/** The menu: this far ahead of the head when it opens, at eye height. */
const MENU_DISTANCE = 0.8;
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
 * The card: left of the readouts and as low, turned to the eyes, out of the way of the
 * sky ahead (docs/TRAINING.md, "WebXR placement & comfort rules"). Its timer runs: redrawn at
 * most this often, ms.
 */
const CARD_AT = new Vector3(-0.42, -0.2, 0.5);
const CARD_TURN = -Math.atan2(0.42, 0.5), CARD_TILT = 0.3;
const CARD_EVERY = 100;
/** A remote's laser while the menu is open: this thick, and this long when it misses, m at full size. */
const LASER_WIDTH = 0.003, LASER_REACH = 1.5;
/**
 * A stick's arrow: this tall, this far over the stick, m at full size; it glides its own
 * length the way to move, once every STICK_CYCLE ms.
 */
const STICK_ARROW = 0.045, STICK_OVER = 0.045, STICK_CYCLE = 900;
const ORANGE = '#ffb347', DIM = '#bcd', WHITE = '#fff', GREEN = '#7ef09a', RED = '#ff8080', BLUE = '#2f7de1';
const TONES: Record<VrLine['tone'], string> = { plain: WHITE, dim: DIM, ok: GREEN, warn: ORANGE, bad: RED };

function board(scene: Scene, name: string, width: number, height: number, px: number, parent: TransformNode) {
  const mesh = CreatePlane(name, { width, height }, scene);
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.renderingGroupId = PANEL_GROUP;
  const texture = new DynamicTexture(name, { width: px, height: Math.round(px * height / width) }, scene, true);
  texture.hasAlpha = true;
  const material = new StandardMaterial(name, scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.emissiveColor = Color3.White();
  material.disableLighting = true;
  material.backFaceCulling = false;
  mesh.material = material;
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const size = texture.getSize();
  return { mesh, texture, ctx, w: size.width, h: size.height, dispose() { mesh.dispose(); texture.dispose(); material.dispose(); } };
}

function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(8, 14, 22, 0.78)';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 28);
  ctx.fill();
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
  readoutsAt.position.copyFrom(READOUTS_AT);
  readoutsAt.rotation.x = READOUTS_TILT;
  const readouts = board(scene, 'vr-readouts', 0.34, 0.24, 768, readoutsAt);
  const menuAt = new TransformNode('vr-menu', scene);
  menuAt.parent = root;
  const menu = board(scene, 'vr-menu', 0.5, 0.42, 768, menuAt);
  menu.mesh.setEnabled(false);
  const droneAt = new TransformNode('vr-drone-osd', scene);
  droneAt.parent = root;
  droneAt.position.copyFrom(DRONE_OSD_AT);
  const drone = board(scene, 'vr-drone-osd', DRONE_OSD_WIDTH, DRONE_OSD_WIDTH * DRONE_OSD_SHAPE, 1024, droneAt);
  drone.mesh.setEnabled(false);
  let droneDrawnAt = -Infinity;
  const cardAt = new TransformNode('vr-card', scene);
  cardAt.parent = root;
  cardAt.position.copyFrom(CARD_AT);
  cardAt.rotation.set(CARD_TILT, CARD_TURN, 0);
  const card = board(scene, 'vr-card', 0.4, 0.3, 1024, cardAt);
  card.mesh.setEnabled(false);
  let shownCard = '', cardDrawnAt = -Infinity;

  /** Where the menu's items are on its canvas, px: the first's top, each one's height. */
  const menuRows = { top: 0, height: 1, count: 0 };
  const laserMaterial = new StandardMaterial('vr-laser', scene);
  laserMaterial.emissiveColor = new Color3(0.55, 0.8, 1);
  laserMaterial.disableLighting = true;
  laserMaterial.alpha = 0.8;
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

  /** The menu item ray touches, or null; shows its laser to the menu or into the distance. */
  function point(ray: Ray, i: number, scale: number): number | null {
    const hit = ray.intersectsMesh(menu.mesh);
    const uv = hit.hit ? hit.getTextureCoordinates() : null;
    const length = hit.hit ? hit.distance : LASER_REACH * scale;
    ray.origin.addToRef(ray.direction.scale(length), laserEnd);
    const beam = laser(i);
    beam.setEnabled(true);
    Vector3.CenterToRef(ray.origin, laserEnd, beam.position);
    beam.lookAt(laserEnd);
    beam.scaling.set(LASER_WIDTH * scale, LASER_WIDTH * scale, length);
    if (!uv) return null;
    const row = Math.floor(((1 - uv.y) * menu.h - menuRows.top) / menuRows.height);
    return row >= 0 && row < menuRows.count ? row : null;
  }

  // The arrow drawn once pointing up (and a double one, up and down), turned to each way.
  function arrowTexture(name: string, both: boolean) {
    const texture = new DynamicTexture(name, { width: 128, height: 256 }, scene, true);
    texture.hasAlpha = true;
    const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 256);
    ctx.fillStyle = GREEN;
    ctx.strokeStyle = 'rgba(8, 14, 22, 0.9)';
    ctx.lineWidth = 8;
    const head = (tip: number, base: number) => {
      ctx.beginPath();
      ctx.moveTo(64, tip); ctx.lineTo(118, base); ctx.lineTo(84, base); ctx.lineTo(84, 128);
      ctx.lineTo(44, 128); ctx.lineTo(44, base); ctx.lineTo(10, base); ctx.closePath();
      ctx.stroke(); ctx.fill();
    };
    if (both) { ctx.save(); ctx.translate(0, 256); ctx.scale(1, -1); head(8, 80); ctx.restore(); }
    else { ctx.beginPath(); ctx.rect(44, 120, 40, 120); ctx.stroke(); ctx.fill(); }
    head(8, 80);
    texture.update();
    const material = new StandardMaterial(name, scene);
    material.diffuseTexture = texture;
    material.useAlphaFromDiffuseTexture = true;
    material.emissiveColor = Color3.White();
    material.disableLighting = true;
    material.backFaceCulling = false;
    return material;
  }
  const oneWay = arrowTexture('vr-stick-arrow', false), bothWays = arrowTexture('vr-stick-arrows', true);
  /** Per arrow: a node facing the eyes over the stick, turned to the way, and the arrow gliding on it. */
  const arrows: { at: TransformNode; turn: TransformNode; mesh: Mesh }[] = [];
  function arrow(i: number) {
    if (!arrows[i]) {
      const at = new TransformNode(`vr-stick-${i}`, scene);
      at.billboardMode = TransformNode.BILLBOARDMODE_ALL;
      const turn = new TransformNode(`vr-stick-turn-${i}`, scene);
      turn.parent = at;
      const mesh = CreatePlane(`vr-stick-arrow-${i}`, { width: 0.5, height: 1 }, scene);
      mesh.parent = turn;
      mesh.isPickable = false;
      mesh.renderingGroupId = PANEL_GROUP;
      arrows[i] = { at, turn, mesh };
    }
    return arrows[i];
  }
  const up = new Vector3();

  /** The arrows over the remotes' sticks for cues; none for a remote not seen. */
  function showSticks(cues: readonly VrStickCue[], remotes: readonly VrRemoteAt[], scale: number, now: number) {
    let n = 0;
    Vector3.TransformNormalToRef(Vector3.UpReadOnly, seat.getWorldMatrix(), up);
    up.normalize();
    const glide = (now % STICK_CYCLE) / STICK_CYCLE;
    for (const cue of cues) {
      const remote = remotes.find((r) => r.hand === cue.hand);
      if (!remote) continue;
      const { at, turn, mesh } = arrow(n++);
      at.setEnabled(true);
      remote.at.addToRef(up.scale(STICK_OVER * scale), at.position);
      at.scaling.setAll(STICK_ARROW * scale);
      // Pulled back (y +) shows down, as the stick goes towards the player; x + shows right.
      const angle = cue.axis === 'x' ? -Math.PI / 2 : Math.PI;
      turn.rotation.z = cue.way === 0 ? (cue.axis === 'x' ? Math.PI / 2 : 0) : cue.way > 0 ? angle : angle + Math.PI;
      mesh.material = cue.way === 0 ? bothWays : oneWay;
      mesh.position.y = cue.way === 0 ? 0 : glide * 0.5;
      mesh.visibility = cue.way === 0 ? 1 : 1 - glide * 0.6;
    }
    for (let i = n; i < arrows.length; i++) arrows[i].at.setEnabled(false);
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

  function drawCard(l: VrCard) {
    const { ctx, w, h } = card;
    backdrop(ctx, w, h);
    const pad = 44, width = w - 2 * pad;
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    fitText(ctx, l.title, pad, pad + 44, width, 46, 700);
    ctx.fillStyle = DIM;
    fitText(ctx, l.sub, pad, pad + 90, width, 32, 400);
    let y = pad + 110;
    ctx.fillStyle = TONES[l.head.tone];
    ctx.font = '700 54px system-ui, sans-serif';
    for (const text of wrap(ctx, l.head.text, width).slice(0, 3)) {
      y += 62;
      ctx.fillText(text, pad, y);
    }
    y += 12;
    const barRoom = l.progress === undefined ? 0 : 50;
    ctx.font = '500 38px system-ui, sans-serif';
    for (const line of l.lines) {
      ctx.fillStyle = TONES[line.tone];
      for (const text of wrap(ctx, line.text, width).slice(0, 2)) {
        if (y + 48 > h - pad - barRoom) break;
        y += 48;
        ctx.fillText(text, pad, y);
      }
    }
    if (l.progress !== undefined) {
      const top = h - pad - 24;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.roundRect(pad, top, width, 20, 10);
      ctx.fill();
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.roundRect(pad, top, Math.max(20, width * Math.min(1, l.progress)), 20, 10);
      ctx.fill();
    }
    card.texture.update();
  }

  /** The menu in front of the head, level, facing it. */
  function placeMenu(head: Vector3, facing: number, scale: number) {
    menuAt.position.set(
      head.x / scale + Math.sin(facing) * MENU_DISTANCE, head.y / scale, head.z / scale + Math.cos(facing) * MENU_DISTANCE,
    );
    menuAt.rotation.set(0, facing, 0);
  }

  return {
    /**
     * rays: the remotes' pointing, in the world (direction of length 1). Returns the menu item
     * one of them touches, or null.
     */
    update(
      frame: VrPanelsFrame, scale: number, head: Vector3, facing: number, rays: readonly Ray[] = [],
      remotes: readonly VrRemoteAt[] = [],
    ): number | null {
      if (root.scaling.x !== scale) root.scaling.setAll(scale);
      const now = performance.now();
      const readoutsKey = JSON.stringify([frame.rows, frame.alert, frame.cue]);
      // An alert's first frame shows at once; numbers moving wait their turn.
      const due = now - drawnAt >= READOUTS_EVERY || frame.alert !== lastAlert;
      if (readoutsKey !== shownReadouts && due) {
        shownReadouts = readoutsKey;
        drawnAt = now;
        lastAlert = frame.alert;
        drawReadouts(frame.rows, frame.alert, frame.cue);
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
      const goggles = !open && !!frame.drone;
      if (drone.mesh.isEnabled(false) !== goggles) drone.mesh.setEnabled(goggles);
      if (goggles && now - droneDrawnAt >= DRONE_OSD_EVERY) {
        droneDrawnAt = now;
        drawDroneOsd(drone.ctx, drone.w, drone.h, frame.drone!);
        drone.texture.update();
      }
      const coached = !!frame.card;
      if (card.mesh.isEnabled(false) !== coached) card.mesh.setEnabled(coached);
      if (frame.card && now - cardDrawnAt >= CARD_EVERY) {
        const cardKey = JSON.stringify(frame.card);
        if (cardKey !== shownCard) {
          shownCard = cardKey;
          cardDrawnAt = now;
          drawCard(frame.card);
        }
      }
      let pointed: number | null = null;
      if (frame.menu) {
        const menuKey = JSON.stringify(frame.menu);
        if (menuKey !== shownMenu) {
          shownMenu = menuKey;
          drawMenu(frame.menu);
        }
        menu.mesh.computeWorldMatrix(true);
        rays.forEach((ray, i) => { pointed = point(ray, i, scale) ?? pointed; });
      }
      lasers.forEach((beam, i) => { if (!frame.menu || i >= rays.length) beam.setEnabled(false); });
      showSticks(open ? [] : frame.sticks ?? [], remotes, scale, now);
      return pointed;
    },
    dispose() {
      readouts.dispose();
      menu.dispose();
      drone.dispose();
      card.dispose();
      for (const beam of lasers) beam.dispose();
      laserMaterial.dispose();
      for (const a of arrows) { a.mesh.dispose(); a.turn.dispose(); a.at.dispose(); }
      for (const m of [oneWay, bothWays]) { m.diffuseTexture?.dispose(); m.dispose(); }
      root.dispose();
    },
  };
}

export type XrPanels = ReturnType<typeof createXrPanels>;
