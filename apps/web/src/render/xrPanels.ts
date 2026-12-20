// What the pilot reads in immersive VR, where the page's HTML is not shown (docs/TRAINING.md,
// "dual view"): the flight readouts on a board below the view, an alert line over them (a
// crash, the flying zone), the menu over the paused flight, and a drone's OSD in its FPV view. Each is a canvas drawn into
// the scene, redrawn only when its text changes.
//
// The boards sit on the headset's seat (cameras.ts, seat), not on the head: they stay put as
// the head turns, the readouts like a radio's screen in the hands or an instrument panel. They
// are drawn over the scene (their own rendering group), so a cockpit's walls never hide them,
// and scaled with the player (vrScale), so they keep their size and distance in the eyes.
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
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

export interface VrPanelsFrame {
  rows: readonly FlightRow[];
  /** A crash, the flying zone, a stall: over the readouts, orange. */
  alert?: string;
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
const ORANGE = '#ffb347', DIM = '#bcd', WHITE = '#fff';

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

  let shownReadouts = '', shownMenu = '', drawnAt = -Infinity;
  let menuOpen = false;
  let lastAlert: string | undefined;

  function drawReadouts(rows: readonly FlightRow[], alert: string | undefined) {
    const { ctx, w, h } = readouts;
    backdrop(ctx, w, h);
    const pad = 36;
    let y = pad;
    if (alert) {
      ctx.fillStyle = ORANGE;
      ctx.font = '700 40px system-ui, sans-serif';
      for (const line of wrap(ctx, alert, w - 2 * pad).slice(0, 2)) {
        y += 44;
        ctx.fillText(line, pad, y);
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
    m.items.forEach((label, i) => {
      const y = top + i * item;
      if (i === m.index) {
        ctx.fillStyle = '#2f7de1';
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

  /** The menu in front of the head, level, facing it. */
  function placeMenu(head: Vector3, facing: number, scale: number) {
    menuAt.position.set(
      head.x / scale + Math.sin(facing) * MENU_DISTANCE, head.y / scale, head.z / scale + Math.cos(facing) * MENU_DISTANCE,
    );
    menuAt.rotation.set(0, facing, 0);
  }

  return {
    update(frame: VrPanelsFrame, scale: number, head: Vector3, facing: number) {
      if (root.scaling.x !== scale) root.scaling.setAll(scale);
      const now = performance.now();
      const readoutsKey = JSON.stringify([frame.rows, frame.alert]);
      // An alert's first frame shows at once; numbers moving wait their turn.
      const due = now - drawnAt >= READOUTS_EVERY || frame.alert !== lastAlert;
      if (readoutsKey !== shownReadouts && due) {
        shownReadouts = readoutsKey;
        drawnAt = now;
        lastAlert = frame.alert;
        drawReadouts(frame.rows, frame.alert);
      }
      const open = !!frame.menu;
      if (open && !menuOpen) placeMenu(head, facing, scale);
      if (open !== menuOpen) {
        menuOpen = open;
        menu.mesh.setEnabled(open);
      }
      // Nothing to read: no board.
      const readable = !open && (frame.rows.length > 0 || !!frame.alert);
      if (readouts.mesh.isEnabled(false) !== readable) readouts.mesh.setEnabled(readable);
      const goggles = !open && !!frame.drone;
      if (drone.mesh.isEnabled(false) !== goggles) drone.mesh.setEnabled(goggles);
      if (goggles && now - droneDrawnAt >= DRONE_OSD_EVERY) {
        droneDrawnAt = now;
        drawDroneOsd(drone.ctx, drone.w, drone.h, frame.drone!);
        drone.texture.update();
      }
      if (frame.menu) {
        const menuKey = JSON.stringify(frame.menu);
        if (menuKey !== shownMenu) {
          shownMenu = menuKey;
          drawMenu(frame.menu);
        }
      }
    },
    dispose() {
      readouts.dispose();
      menu.dispose();
      drone.dispose();
      root.dispose();
    },
  };
}

export type XrPanels = ReturnType<typeof createXrPanels>;
