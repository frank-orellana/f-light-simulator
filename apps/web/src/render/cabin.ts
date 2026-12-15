// A full-size cabin around the pilot's eye: a thin frame and an instrument panel with live
// gauges. Each gauge face is drawn once into a texture; only needles and cards move.
import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AircraftState } from '@f-light/core/flightModel';
import { rotate } from '@f-light/core/math';

const DEG = Math.PI / 180;
const KNOTS = 1.9438, FEET = 3.2808, FPM = 196.85; // per m/s, m, m/s
const TEXTURE = 256;
/** The yoke per rad of surface: wheel turn (rad) per aileron, travel (m) per elevator. */
const YOKE_TURN = 2.5, YOKE_TRAVEL = 0.35;

export interface Cabin {
  readonly node: TransformNode;
  update(state: AircraftState): void;
  dispose(): void;
}

/** One dial: a disc in the panel, with the face drawn by draw() in a 256 px square. */
type Draw = (g: CanvasRenderingContext2D, c: number) => void;

/** Ticks and numbers round a dial. Angles in degrees, clockwise from 12 o'clock. */
function scale(
  g: CanvasRenderingContext2D, c: number, from: number, to: number, steps: number,
  every: number, label?: (i: number) => string,
) {
  g.strokeStyle = '#fff'; g.fillStyle = '#fff';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= steps; i++) {
    const a = (from + (to - from) * i / steps) * DEG;
    const major = i % every === 0;
    const [s, k] = [Math.sin(a), -Math.cos(a)];
    g.lineWidth = major ? c * 0.035 : c * 0.018;
    g.beginPath();
    g.moveTo(c + s * c * (major ? 0.74 : 0.82), c + k * c * (major ? 0.74 : 0.82));
    g.lineTo(c + s * c * 0.93, c + k * c * 0.93);
    g.stroke();
    const text = major && label?.(i / every);
    if (!text) continue;
    g.font = `bold ${c * (text.length > 2 ? 0.15 : 0.2)}px sans-serif`;
    g.fillText(text, c + s * c * 0.56, c + k * c * 0.56);
  }
}

/** A coloured band round the edge, from and to in degrees clockwise from 12 o'clock. */
function arc(g: CanvasRenderingContext2D, c: number, from: number, to: number, colour: string, radius = 0.88) {
  g.strokeStyle = colour; g.lineWidth = c * 0.07;
  g.beginPath();
  g.arc(c, c, c * radius, (from - 90) * DEG, (to - 90) * DEG);
  g.stroke();
}

// Airspeed 0–200 kt over 0–320°; tachometer 0–3500 rpm over -125..125°; vertical speed ±2000
// ft/min either side of 9 o'clock; altimeter 1000 ft a turn.
const ASI_TOP = 200, ASI_SWEEP = 320;
const asiAngle = (kt: number) => Math.min(ASI_TOP, Math.max(0, kt)) / ASI_TOP * ASI_SWEEP;
const TACH_TOP = 3500;
const tachAngle = (rpm: number) => -125 + Math.min(TACH_TOP, Math.max(0, rpm)) / TACH_TOP * 250;
const vsiAngle = (fpm: number) => -90 + Math.min(2000, Math.max(-2000, fpm)) / 2000 * 170;

const FACES: Record<string, Draw> = {
  airspeed(g, c) {
    // White: flaps; green: normal; yellow: caution; red line: never exceed (a 172's).
    arc(g, c, asiAngle(33), asiAngle(85), '#fff', 0.8);
    arc(g, c, asiAngle(44), asiAngle(129), '#2b2');
    arc(g, c, asiAngle(129), asiAngle(163), '#ec2');
    arc(g, c, asiAngle(162), asiAngle(165), '#e22');
    scale(g, c, 0, ASI_SWEEP, 40, 4, (i) => (i > 1 && i < 9 ? String(i * 20) : ''));
  },
  altimeter(g, c) { scale(g, c, 0, 360, 50, 5, (i) => (i < 10 ? String(i) : '')); },
  tachometer(g, c) {
    arc(g, c, tachAngle(2100), tachAngle(2700), '#2b2');
    arc(g, c, tachAngle(2690), tachAngle(2730), '#e22');
    scale(g, c, -125, 125, 35, 5, (i) => String(i * 5));
  },
  vertical(g, c) {
    scale(g, c, -90, 80, 20, 5, (i) => (i ? String(i * 5) : '0'));
    scale(g, c, -90, -260, 20, 5, (i) => (i && i < 4 ? String(i * 5) : ''));
  },
  heading(g, c) { // the card turns; the lubber line is fixed
    scale(g, c, 0, 360, 72, 6, (i) => (i < 12 ? String(i * 3) : ''));
  },
  attitude(g, c) { // the ball: sky and ground with pitch lines every 10°, moved by update()
    g.fillStyle = '#3a7bd5'; g.fillRect(0, 0, 2 * c, c);
    g.fillStyle = '#8a5a2b'; g.fillRect(0, c, 2 * c, c);
    g.strokeStyle = '#fff'; g.lineWidth = c * 0.025;
    g.beginPath(); g.moveTo(0, c); g.lineTo(2 * c, c); g.stroke();
    for (const p of [-20, -10, 10, 20]) {
      const y = c - p * ATTITUDE_PER_DEGREE * 2 * c, half = c * (Math.abs(p) === 10 ? 0.18 : 0.3);
      g.beginPath(); g.moveTo(c - half, y); g.lineTo(c + half, y); g.stroke();
    }
  },
};
/** The attitude ball's pitch lines: share of the dial's diameter per degree. */
const ATTITUDE_PER_DEGREE = 0.011;

/**
 * w: the cabin's inner width, m. Everything is placed relative to the pilot's eye (the
 * node's origin): x right, y up, z forward. layer: the cockpit cameras' layer mask.
 */
export function buildCabin(scene: Scene, parent: TransformNode, w: number, layer: number): Cabin {
  const node = new TransformNode('cabin', scene);
  node.parent = parent;
  const paint = (name: string, r: number, g: number, b: number) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = Color3.Black();
    return m;
  };
  const glow = (name: string, colour: Color3) => { // unlit: readable whatever the sun does
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true;
    m.emissiveColor = colour;
    return m;
  };
  const box = (name: string, size: [number, number, number], at: [number, number, number],
    material: StandardMaterial, parentNode: TransformNode = node) => {
    const mesh = MeshBuilder.CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, scene);
    mesh.position.set(...at);
    mesh.material = material;
    mesh.parent = parentNode;
    return mesh;
  };

  // The frame: thin posts and a roof under the high wing; the gaps are the windows.
  const frame = paint('cabinFrame', 0.78, 0.78, 0.76);
  const trim = paint('cabinTrim', 0.2, 0.2, 0.21);
  const t = 0.035 * w; // posts
  const side = w / 2 + t / 2;
  const sill = -0.17 * w; // top of the glare shield and the door sills, below the eye
  const roof = 0.35 * w;
  const front = 0.62 * w; // the panel's face, ahead of the eye
  const back = -0.45 * w;
  const depth = front - back, midZ = (front + back) / 2;
  const panelHeight = 0.42 * w;
  box('panel', [w, panelHeight, t], [0, sill - panelHeight / 2, front + t / 2], trim);
  box('glare', [w, t, 0.18 * w], [0, sill + t / 2, front + 0.06 * w], trim);
  // The windscreen slopes up and away to the wing's leading edge, in one piece.
  const windscreenTop = front + 0.25 * w;
  for (const x of [-side, side]) {
    box('door', [t, 0.5 * w, depth], [x, sill - 0.25 * w, midZ], trim);
    const post = box('pillarA', [t, roof - sill, t], [x, (roof + sill) / 2, (front + windscreenTop) / 2], frame);
    post.rotation.x = -Math.atan2(windscreenTop - front, roof - sill);
    box('pillarB', [t, roof - sill, t], [x, (roof + sill) / 2, back + 0.15 * w], frame);
  }
  // Closed below the windows: a floor, the firewall under the panel and a wall behind
  // the seats, up to the windows. Looking down or back does not see through the aircraft.
  const floor = sill - 0.5 * w; // the doors' bottom
  box('floor', [w + 2 * t, t, depth + 2 * t], [0, floor - t / 2, midZ], trim);
  box('firewall', [w + 2 * t, sill - panelHeight - floor, t], [0, (sill - panelHeight + floor) / 2, front + t / 2], trim);
  box('rearWall', [w + 2 * t, sill - floor, t], [0, (sill + floor) / 2, back - t / 2], trim);
  box('roof', [w + 2 * t, t, windscreenTop - back], [0, roof + t / 2, (windscreenTop + back) / 2], frame);
  box('bow', [w, t, t], [0, roof, windscreenTop], frame);

  // The gauges in front of the pilot, narrow enough for a phone held upright: the basic six,
  // with the tachometer where the turn coordinator would be.
  const r = 0.045 * w; // a little larger than life, to read on a phone
  const gap = 2.3 * r;
  const top = sill - 0.02 * w - r;
  const z = front - 0.001; // a hair in front of the panel
  const textures: DynamicTexture[] = [];
  const dial = (name: string, x: number, y: number) => {
    const texture = new DynamicTexture(`${name}Face`, TEXTURE, scene, true);
    textures.push(texture);
    const g = texture.getContext() as unknown as CanvasRenderingContext2D;
    const c = TEXTURE / 2;
    g.fillStyle = '#111'; g.fillRect(0, 0, TEXTURE, TEXTURE);
    FACES[name](g, c);
    texture.update(false); // canvas rows top down, as drawn
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    const material = glow(`${name}Face`, Color3.Black()); // the texture alone
    material.emissiveTexture = texture;
    const face = MeshBuilder.CreateDisc(name, { radius: r, tessellation: 40 }, scene);
    face.material = material;
    const at = new TransformNode(`${name}At`, scene);
    at.parent = node;
    at.position.set(x, y, z);
    face.parent = at;
    // The bezel: a dark ring round the face.
    const bezel = MeshBuilder.CreateTorus(`${name}Bezel`, { diameter: 2 * r, thickness: 0.12 * r, tessellation: 32 }, scene);
    bezel.rotation.x = Math.PI / 2;
    bezel.material = trim;
    bezel.parent = at;
    return { at, face, texture };
  };
  const white = glow('needle', new Color3(0.95, 0.95, 0.95));
  const orange = glow('symbol', new Color3(1, 0.55, 0.1));
  /** A needle turning round the dial's centre. rotation.z turns it anticlockwise as the pilot sees it. */
  const needle = (at: TransformNode, length: number, width = 0.06 * r) => {
    const pivot = new TransformNode('pivot', scene);
    pivot.parent = at;
    pivot.position.z = -0.004;
    box('needle', [width, length, 0.002], [0, length / 2 - 0.15 * r, 0], white, pivot);
    return pivot;
  };

  const airspeed = dial('airspeed', -gap, top);
  const attitude = dial('attitude', 0, top);
  const altimeter = dial('altimeter', gap, top);
  const heading = dial('heading', 0, top - gap);
  const vertical = dial('vertical', gap, top - gap);
  const tachometer = dial('tachometer', -gap, top - gap);
  const speedNeedle = needle(airspeed.at, 0.85 * r);
  const hundreds = needle(altimeter.at, 0.85 * r);
  const thousands = needle(altimeter.at, 0.55 * r, 0.12 * r);
  const climbNeedle = needle(vertical.at, 0.85 * r);
  const rpmNeedle = needle(tachometer.at, 0.85 * r);
  // Fixed marks over the moving parts: the little airplane and the heading's lubber line.
  for (const x of [-1, 1]) box('wingMark', [0.35 * r, 0.06 * r, 0.002], [x * 0.3 * r, 0, -0.005], orange, attitude.at);
  box('dot', [0.08 * r, 0.08 * r, 0.002], [0, 0, -0.005], orange, attitude.at);
  box('lubber', [0.05 * r, 0.25 * r, 0.002], [0, 0.8 * r, -0.005], orange, heading.at);

  // The yoke, just below the view with its horns either side of the gauges (as from a seat):
  // its column slides out of the panel as it is pulled, and the wheel turns with the ailerons.
  const black = paint('yoke', 0.06, 0.06, 0.07);
  const hubY = -0.27 * w, hubZ = 0.38 * w;
  const yoke = new TransformNode('yoke', scene);
  yoke.parent = node;
  yoke.position.set(0, hubY, hubZ);
  // The column slopes down into the panel under the gauges, not across them.
  const reach = front - hubZ, drop = 0.15 * w;
  const column = box('column', [0.025 * w, 0.025 * w, Math.hypot(reach, drop)], [0, -drop / 2, reach / 2], black, yoke);
  column.rotation.x = Math.atan2(drop, reach);
  const wheel = new TransformNode('wheel', scene);
  wheel.parent = yoke;
  const half = 0.17 * w, horn = 0.09 * w, bar = 0.022 * w;
  box('bar', [2 * half, bar, bar], [0, 0, 0], black, wheel);
  for (const x of [-half, half]) box('grip', [bar * 1.2, horn, bar * 1.2], [x, horn / 2, 0], black, wheel);

  for (const mesh of node.getChildMeshes()) mesh.layerMask = layer;

  return {
    node,
    update(s) {
      const fwd = rotate(s.orientation, [0, 0, 1]);
      const up = rotate(s.orientation, [0, 1, 0]);
      const right = rotate(s.orientation, [1, 0, 0]);
      speedNeedle.rotation.z = -asiAngle(Math.hypot(...s.velocity) * KNOTS) * DEG;
      const feet = s.position[1] * FEET;
      hundreds.rotation.z = -(feet / 1000) * 2 * Math.PI;
      thousands.rotation.z = -(feet / 10000) * 2 * Math.PI;
      climbNeedle.rotation.z = -vsiAngle(s.velocity[1] * FPM) * DEG;
      rpmNeedle.rotation.z = -tachAngle(s.power?.rpm ?? 0) * DEG;
      // The card turns the other way to the aircraft, so the heading sits under the lubber line.
      heading.face.rotation.z = Math.atan2(fwd[0], fwd[2]);
      const pitch = Math.asin(Math.max(-1, Math.min(1, fwd[1])));
      const bank = Math.atan2(-right[1], up[1]); // right wing down: positive
      attitude.face.rotation.z = bank; // banked right, the horizon tilts anticlockwise
      attitude.texture.vOffset = -(pitch / DEG) * ATTITUDE_PER_DEGREE; // nose up: the horizon drops
      const parts = s.parts;
      if (parts) {
        // Full aileron (about 0.3 rad) turns the wheel about 45°; full up elevator pulls 10 cm.
        wheel.rotation.z = -(parts.aileronLeft - parts.aileronRight) / 2 * YOKE_TURN;
        yoke.position.z = hubZ + parts.elevator * YOKE_TRAVEL;
      }
    },
    dispose() {
      node.dispose(false, true); // with its own materials and textures
      for (const texture of textures) texture.dispose();
    },
  };
}
