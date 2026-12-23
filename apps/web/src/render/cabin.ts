// A full-size cabin around the pilot's eye: a thin frame and an instrument panel with live
// gauges. Each gauge face is drawn once into a texture; only needles and cards move.
import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AircraftState } from '@f-light/core/flightModel';
import { rotateInto, vec3, type Vec3 } from '@f-light/core/math';

const DEG = Math.PI / 180;
const KNOTS = 1.9438, FEET = 3.2808, FPM = 196.85; // per m/s, m, m/s
const TEXTURE = 256;
/** The yoke per rad of surface: wheel turn (rad) per aileron, travel (m) per elevator. */
const YOKE_TURN = 2.5, YOKE_TRAVEL = 0.35;
/** Rudder pedal travel, m per rad of rudder: full rudder (about 0.4 rad) pushes one pedal 8 cm. */
const PEDAL_TRAVEL = 0.2;
/** Push-pull knobs (throttle, mixture), out of the panel closed or cut off; the flaps lever's
 *  travel down its slot from up to full. Shares of the cabin's width. */
const KNOB_TRAVEL = 0.06, FLAP_LEVER_TRAVEL = 0.08;
/** The panel's switches (master, avionics, magnetos), tipped up on and down off, rad; each is
 *  switched on this long after the cabin is first shown, one after another as in a start-up,
 *  and takes SWITCH_FLIP seconds to go over. */
const SWITCH_ON = -0.4, SWITCH_OFF = 0.4;
const SWITCH_AFTER = [0.5, 0.9, 1.3], SWITCH_FLIP = 0.12;
/** A helicopter's cyclic stick leans this many times its rotor disc's tilt (8° of tilt: 16°). */
const CYCLIC_LEAN = 2;
/** A helicopter's collective lever: raised this far at the top of its range, rad. */
const COLLECTIVE_RAISE = 0.35;

export interface Cabin {
  readonly node: TransformNode;
  /** dt: seconds since the last call. */
  update(state: AircraftState, dt: number): void;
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
// A helicopter's dual tachometer: 0–120 % over the same sweep.
const ROTOR_TOP = 120;
const rotorAngle = (percent: number) => -125 + Math.min(ROTOR_TOP, Math.max(0, percent)) / ROTOR_TOP * 250;
// A helicopter's manifold pressure: 10–35 inHg over the same sweep.
const MAP_LOW = 10, MAP_TOP = 35;
const manifoldAngle = (inHg: number) => -125 + (Math.min(MAP_TOP, Math.max(MAP_LOW, inHg)) - MAP_LOW) / (MAP_TOP - MAP_LOW) * 250;
const vsiAngle = (fpm: number) => -90 + Math.min(2000, Math.max(-2000, fpm)) / 2000 * 170;
// Fuel: empty to full over -60..60°. Turn coordinator: a standard rate turn (3°/s, two
// minutes a full turn) banks its little airplane to the 20° marks.
const fuelAngle = (share: number) => -60 + Math.min(1, Math.max(0, share)) * 120;
const STANDARD_RATE = 3 * DEG, STANDARD_BANK = 20 * DEG;
const AHEAD: Vec3 = [0, 0, 1], ABOVE: Vec3 = [0, 1, 0], RIGHT: Vec3 = [1, 0, 0];
/** The compass card shows this much of its 360° at a time, degrees. */
const COMPASS_WINDOW = 60;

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
  rotorTach(g, c) { // a helicopter's dual tachometer, in % of 100 % rotor speed (the piston trainer's)
    arc(g, c, rotorAngle(97), rotorAngle(108), '#2b2');
    arc(g, c, rotorAngle(108.5), rotorAngle(110), '#e22');
    arc(g, c, rotorAngle(85), rotorAngle(97), '#ec2');
    scale(g, c, -125, 125, 24, 4, (i) => String(i * 20));
    g.font = `bold ${c * 0.16}px sans-serif`; g.fillStyle = '#fff';
    g.fillText('E', c * 0.72, c * 1.42);
    g.fillStyle = '#f90';
    g.fillText('R', c * 1.28, c * 1.42);
  },
  manifold(g, c) { // a piston helicopter's manifold pressure, inHg (the limit is an estimate)
    arc(g, c, manifoldAngle(15), manifoldAngle(25), '#2b2');
    arc(g, c, manifoldAngle(25), manifoldAngle(25.4), '#e22');
    scale(g, c, -125, 125, 25, 5, (i) => String(10 + 5 * i));
    g.font = `bold ${c * 0.13}px sans-serif`; g.fillStyle = '#fff'; g.textAlign = 'center';
    g.fillText('MAP', c, c * 1.38);
    g.fillText('IN HG', c, c * 1.56);
  },
  vertical(g, c) {
    scale(g, c, -90, 80, 20, 5, (i) => (i ? String(i * 5) : '0'));
    scale(g, c, -90, -260, 20, 5, (i) => (i && i < 4 ? String(i * 5) : ''));
  },
  fuel(g, c) {
    arc(g, c, fuelAngle(0), fuelAngle(0.12), '#e22');
    scale(g, c, -60, 60, 8, 4, (i) => ['E', '½', 'F'][i]);
  },
  turn(g, c) { // the airplane symbol and the ball move; these are the level and rate marks
    g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = c * 0.04;
    for (const a of [-90, 90, -90 - STANDARD_BANK / DEG, 90 + STANDARD_BANK / DEG]) {
      const r = a * DEG;
      g.beginPath();
      g.moveTo(c + Math.sin(r) * c * 0.78, c - Math.cos(r) * c * 0.78);
      g.lineTo(c + Math.sin(r) * c * 0.93, c - Math.cos(r) * c * 0.93);
      g.stroke();
    }
    g.font = `bold ${c * 0.18}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('L', c * 0.3, c * 1.42);
    g.fillText('R', c * 1.7, c * 1.42);
    g.font = `${c * 0.12}px sans-serif`;
    g.fillText('2 MIN', c, c * 1.82);
    // The ball's glass tube, curved like the real one.
    g.strokeStyle = '#999'; g.lineWidth = c * 0.16;
    g.beginPath(); g.arc(c, c * 0.35, c * 1.0, 65 * DEG, 115 * DEG); g.stroke();
    g.strokeStyle = '#000'; g.lineWidth = c * 0.02;
    for (const x of [-0.1, 0.1]) { g.beginPath(); g.moveTo(c * (1 + x), c * 1.24); g.lineTo(c * (1 + x), c * 1.44); g.stroke(); }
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
/** heli: a helicopter's cabin: a cyclic stick and a collective lever in place of the yoke, and
 *  a dual tachometer (engine and rotor) in place of the engine's. */
export function buildCabin(scene: Scene, parent: TransformNode, w: number, layer: number, heli = false): Cabin {
  const node = new TransformNode('cabin', scene);
  node.parent = parent;
  /** Every material made here: frozen once built, all but the two whose texture slides. */
  const made: StandardMaterial[] = [];
  const paint = (name: string, r: number, g: number, b: number) => {
    const m = new StandardMaterial(name, scene);
    made.push(m);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = Color3.Black();
    return m;
  };
  const glow = (name: string, colour: Color3) => { // unlit: readable whatever the sun does
    const m = new StandardMaterial(name, scene);
    made.push(m);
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
  // Window frames: a rail along each side's sill, the rear side windows behind the doors'
  // pillars, and the rear window over the back wall in two panes.
  for (const x of [-side, side]) {
    box('windowSill', [1.4 * t, 0.6 * t, depth], [x, sill, midZ], frame);
    box('rearPillar', [t, roof - sill, t], [x, (roof + sill) / 2, back + t / 2], frame);
  }
  box('rearSill', [w, 0.6 * t, 1.4 * t], [0, sill, back], frame);
  box('rearMullion', [0.6 * t, roof - sill, 0.6 * t], [0, (roof + sill) / 2, back], frame);
  // Trim: a lighter panel inside each door with an armrest and a handle, carpet on the floor
  // and a headliner under the roof.
  const panel = paint('cabinDoorPanel', 0.42, 0.4, 0.37);
  const inner = w / 2; // the doors' inner face
  for (const x of [-1, 1]) {
    box('doorPanel', [0.01 * w, 0.36 * w, 0.6 * depth], [x * (inner - 0.005 * w), sill - 0.22 * w, midZ - 0.05 * w], panel);
    box('armrest', [0.05 * w, 0.035 * w, 0.3 * w], [x * (inner - 0.035 * w), sill - 0.17 * w, -0.05 * w], trim);
    box('doorHandle', [0.02 * w, 0.02 * w, 0.08 * w], [x * (inner - 0.02 * w), sill - 0.08 * w, 0.18 * w], frame);
  }
  box('carpet', [w, 0.006 * w, depth], [0, floor + 0.003 * w, midZ], paint('cabinCarpet', 0.12, 0.13, 0.15));
  box('headliner', [w, 0.008 * w, windscreenTop - back - t], [0, roof - 0.004 * w, (windscreenTop + back) / 2],
    paint('cabinHeadliner', 0.68, 0.66, 0.62));

  // The seats: the pilot's under the eye, its back low enough to look back over, and a bench
  // for two against the rear wall.
  const seat = paint('cabinSeat', 0.3, 0.26, 0.22);
  const cushion = 0.07 * w;
  box('seat', [0.42 * w, cushion, 0.34 * w], [0, floor + 0.2 * w, -0.02 * w], seat);
  const seatBack = box('seatBack', [0.42 * w, 0.3 * w, 0.06 * w], [0, floor + 0.37 * w, -0.2 * w], seat);
  seatBack.rotation.x = -0.15; // reclined a little
  box('rearSeat', [w, cushion, 0.18 * w], [0, floor + 0.2 * w, back + 0.11 * w], seat);
  box('rearSeatBack', [w, 0.4 * w, 0.06 * w], [0, floor + 0.43 * w, back + 0.03 * w], seat);

  // The gauges in front of the pilot, narrow enough for a phone held upright: the basic six,
  // and to their right the tachometer over the fuel gauge.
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
  const turn = dial('turn', -gap, top - gap);
  const tachometer = dial(heli ? 'rotorTach' : 'tachometer', 2 * gap, top);
  const fuel = dial('fuel', 2 * gap, top - gap);
  // A helicopter's manifold pressure gauge, left of the airspeed (its power is set by it).
  const manifold = heli ? dial('manifold', -2 * gap, top) : undefined;
  const manifoldNeedle = manifold && needle(manifold.at, 0.85 * r);
  const speedNeedle = needle(airspeed.at, 0.85 * r);
  const hundreds = needle(altimeter.at, 0.85 * r);
  const thousands = needle(altimeter.at, 0.55 * r, 0.12 * r);
  const climbNeedle = needle(vertical.at, 0.85 * r);
  const rpmNeedle = needle(tachometer.at, 0.85 * r); // a helicopter's: the engine's
  const rotorNeedle = heli ? needle(tachometer.at, 0.7 * r, 0.09 * r) : undefined;
  if (rotorNeedle) for (const mesh of rotorNeedle.getChildMeshes()) mesh.material = orange;
  if (rotorNeedle) rpmNeedle.position.z -= 0.003; // the thin one in front, where they meet
  const fuelNeedle = needle(fuel.at, 0.8 * r);
  // The turn coordinator's little airplane, banking with the rate of turn, and its ball.
  const turnPlane = new TransformNode('turnPlane', scene);
  turnPlane.parent = turn.at;
  turnPlane.position.z = -0.005;
  box('turnWings', [1.5 * r, 0.08 * r, 0.002], [0, 0, 0], white, turnPlane);
  box('turnBody', [0.14 * r, 0.14 * r, 0.002], [0, 0, 0], white, turnPlane);
  box('turnFin', [0.05 * r, 0.22 * r, 0.002], [0, 0.11 * r, 0], white, turnPlane);
  const ball = MeshBuilder.CreateDisc('turnBall', { radius: 0.075 * r, tessellation: 16 }, scene);
  ball.material = glow('turnBall', new Color3(0.05, 0.05, 0.05));
  ball.parent = turn.at;
  ball.position.set(0, -0.34 * r, -0.004);
  const ballBack = MeshBuilder.CreateDisc('turnBallRim', { radius: 0.09 * r, tessellation: 16 }, scene);
  ballBack.material = white;
  ballBack.parent = ball;
  ballBack.position.z = 0.0005;

  // The magnetic compass on top of the glare shield: a card seen through a window, turning
  // as the aircraft does. Drawn as a tape (headings grow to the right) so it reads at a glance.
  const compassTexture = new DynamicTexture('compassCard', { width: 1024, height: 128 }, scene, true);
  textures.push(compassTexture);
  {
    const g = compassTexture.getContext() as unknown as CanvasRenderingContext2D;
    g.fillStyle = '#111'; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const NAMES: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    for (let h = 0; h < 360; h += 5) {
      const x = h / 360 * 1024;
      const major = h % 30 === 0;
      g.lineWidth = major ? 4 : 2;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, major ? 40 : 24); g.stroke();
      if (!major) continue;
      g.font = `bold ${NAMES[h] ? 56 : 44}px sans-serif`;
      g.fillText(NAMES[h] ?? String(h / 10), x, 88);
    }
    compassTexture.update(false);
  }
  compassTexture.wrapU = Texture.WRAP_ADDRESSMODE;
  compassTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
  compassTexture.uScale = COMPASS_WINDOW / 360;
  const compassFace = glow('compassFace', Color3.Black());
  compassFace.emissiveTexture = compassTexture;
  const compassW = 0.14 * w, compassH = 0.035 * w;
  const compass = new TransformNode('compass', scene);
  compass.parent = node;
  compass.position.set(0, sill + t + compassH / 2 + 0.01 * w, front - 0.02 * w);
  box('compassCase', [compassW + 0.015 * w, compassH + 0.015 * w, 0.03 * w], [0, 0, 0.016 * w], trim, compass);
  const glass = MeshBuilder.CreatePlane('compassWindow', { width: compassW, height: compassH }, scene);
  glass.material = compassFace;
  glass.parent = compass;
  box('compassLubber', [0.004 * w, compassH, 0.002], [0, 0, -0.002], orange, compass);
  /** Turn rate, rad/s, smoothed like the real gyro. */
  let turnRate = 0;
  /** Seconds the cabin has been shown, for the start-up's switches. */
  let shown = 0;
  // The aircraft's axes and spin in the world, written each frame: no garbage.
  const fwd = vec3(), up = vec3(), right = vec3(), spin = vec3();
  // Fixed marks over the moving parts: the little airplane and the heading's lubber line.
  for (const x of [-1, 1]) box('wingMark', [0.35 * r, 0.06 * r, 0.002], [x * 0.3 * r, 0, -0.005], orange, attitude.at);
  box('dot', [0.08 * r, 0.08 * r, 0.002], [0, 0, -0.005], orange, attitude.at);
  box('lubber', [0.05 * r, 0.25 * r, 0.002], [0, 0.8 * r, -0.005], orange, heading.at);

  // The yoke, just below the view with its horns either side of the gauges (as from a seat):
  // its column slides out of the panel as it is pulled, and the wheel turns with the ailerons.
  const black = paint('yoke', 0.06, 0.06, 0.07);
  const hubY = -0.27 * w, hubZ = 0.38 * w;
  const knobY = sill - 0.3 * w;
  const flapTop = knobY + 0.05 * w;
  // Not built in a helicopter, which has none of them.
  const controls = heli ? undefined : airplaneControls();
  function airplaneControls() {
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
    // An airplane's lower panel: the throttle (black) and mixture (red) knobs right of the
    // column, pulled out as they close; the flaps lever further right, down a notch at a time;
    // the master and magneto switches on the left.
    const knobs = new TransformNode('knobs', scene);
    knobs.parent = node;
    const plunger = (name: string, x: number, colour: StandardMaterial) => {
      const at = new TransformNode(name, scene);
      at.parent = knobs;
      at.position.set(x, knobY, front);
      const shaft = MeshBuilder.CreateCylinder(`${name}Shaft`, { diameter: 0.008 * w, height: 0.1 * w, tessellation: 8 }, scene);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = 0.04 * w; // mostly inside the panel
      shaft.material = frame;
      shaft.parent = at;
      const knob = MeshBuilder.CreateCylinder(`${name}Knob`, { diameter: 0.035 * w, height: 0.02 * w, tessellation: 16 }, scene);
      knob.rotation.x = Math.PI / 2;
      knob.position.z = -0.012 * w;
      knob.material = colour;
      knob.parent = at;
      return at;
    };
    const throttleKnob = plunger('throttleKnob', 0.1 * w, black);
    const mixtureKnob = plunger('mixtureKnob', 0.17 * w, paint('mixture', 0.7, 0.08, 0.06));
    box('flapSlot', [0.01 * w, 0.1 * w, 0.004 * w], [0.32 * w, flapTop - 0.04 * w, front - 0.002 * w], black, knobs);
    const flapLever = box('flapLever', [0.04 * w, 0.012 * w, 0.03 * w], [0.32 * w, flapTop, front - 0.015 * w], frame, knobs);
    const switchPlate = paint('switchPlate', 0.75, 0.1, 0.08);
    const switches = ['master', 'avionics', 'magnetos'].map((name, i) => {
      const x = -0.36 * w + i * 0.05 * w;
      box(`${name}Base`, [0.03 * w, 0.05 * w, 0.004 * w], [x, knobY, front - 0.002 * w], name === 'master' ? switchPlate : black, knobs);
      const toggle = box(`${name}Toggle`, [0.012 * w, 0.025 * w, 0.012 * w], [x, knobY + 0.008 * w, front - 0.01 * w], frame, knobs);
      toggle.rotation.x = SWITCH_OFF; // switched on in update(), as in a start-up
      return toggle;
    });
    return { yoke, wheel, knobs, throttleKnob, mixtureKnob, flapLever, switches };
  }
  // A helicopter's cyclic stick between the knees, leaning as the rotor disc tilts, and its
  // collective lever at the seat's left, raised with the blade pitch.
  let cyclic: TransformNode | undefined, collective: TransformNode | undefined;
  if (heli) {
    cyclic = new TransformNode('cyclic', scene);
    cyclic.parent = node;
    cyclic.position.set(0, floor + 0.03 * w, 0.2 * w);
    const length = 0.36 * w;
    box('cyclicStick', [0.025 * w, length, 0.025 * w], [0, length / 2, 0], black, cyclic);
    box('cyclicGrip', [0.04 * w, 0.09 * w, 0.04 * w], [0, length + 0.03 * w, 0], black, cyclic);
    collective = new TransformNode('collective', scene);
    collective.parent = node;
    collective.position.set(-0.3 * w, floor + 0.2 * w, -0.1 * w);
    const reachOut = 0.35 * w;
    box('collectiveLever', [0.025 * w, 0.025 * w, reachOut], [0, 0, reachOut / 2], black, collective);
    box('throttleGrip', [0.045 * w, 0.045 * w, 0.09 * w], [0, 0, reachOut], black, collective);
  }

  // The rudder pedals on the floor under the panel, one for each foot: pushing one moves it
  // forward and brings the other back, as the rudder cables link them.
  const pedalY = floor + 0.07 * w, pedalZ = front - 0.1 * w;
  const pedals = [-1, 1].map((side) => {
    const pedal = box(side < 0 ? 'pedalLeft' : 'pedalRight', [0.08 * w, 0.12 * w, 0.015 * w], [side * 0.11 * w, pedalY, pedalZ], black);
    pedal.rotation.x = 0.35; // the top leans toward the firewall, under the toes
    return pedal;
  });
  box('pedalBar', [0.3 * w, 0.015 * w, 0.015 * w], [0, floor + 0.02 * w, pedalZ + 0.05 * w], black);

  // What stands still against the same part is one mesh per material: a draw call each, not one
  // per box. moves: what update() moves or setEnabled() hides, with what hangs on it. Anything
  // new that does must be in it, or it stays where it is drawn now.
  const moves = new Set<TransformNode>([
    ...node.getDescendants(false, (n) => n.name === 'pivot') as TransformNode[], turnPlane, ball, ...pedals,
    ...controls ? [controls.yoke, controls.wheel, controls.knobs, controls.throttleKnob, controls.mixtureKnob, controls.flapLever, ...controls.switches] : [],
    airspeed.face, attitude.face, altimeter.face, heading.face, vertical.face, turn.face, tachometer.face, fuel.face,
  ]);
  if (cyclic) moves.add(cyclic);
  if (collective) moves.add(collective);
  const still = new Map<TransformNode, Map<unknown, Mesh[]>>();
  for (const mesh of node.getChildMeshes<Mesh>()) {
    if (moves.has(mesh)) continue;
    let on = mesh.parent as TransformNode;
    while (on !== node && !moves.has(on)) on = on.parent as TransformNode;
    const byMaterial = still.get(on) ?? new Map<unknown, Mesh[]>();
    still.set(on, byMaterial);
    byMaterial.set(mesh.material, [...byMaterial.get(mesh.material) ?? [], mesh]);
  }
  for (const [on, byMaterial] of still) {
    const toPart = Matrix.Invert(on.computeWorldMatrix(true));
    for (const group of byMaterial.values()) {
      if (group.length < 2) continue;
      const one = Mesh.MergeMeshes(group, true, true)!;
      one.name = `cabin_${group[0].material!.name}`;
      one.bakeTransformIntoVertices(toPart);
      one.parent = on;
    }
  }
  for (const mesh of node.getChildMeshes()) mesh.layerMask = layer;
  // The attitude ball's and the compass card's textures slide (vOffset, uOffset in update()),
  // which a frozen material would not send on; the rest never change.
  for (const m of made) if (m !== attitude.face.material && m !== compassFace) m.freeze();

  return {
    node,
    update(s, dt) { // what it moves is in moves, above
      rotateInto(fwd, s.orientation, AHEAD);
      rotateInto(up, s.orientation, ABOVE);
      rotateInto(right, s.orientation, RIGHT);
      const [vx, vy, vz] = s.velocity;
      const speedNow = Math.hypot(vx, vy, vz);
      speedNeedle.rotation.z = -asiAngle(speedNow * KNOTS) * DEG;
      const feet = s.position[1] * FEET;
      hundreds.rotation.z = -(feet / 1000) * 2 * Math.PI;
      thousands.rotation.z = -(feet / 10000) * 2 * Math.PI;
      climbNeedle.rotation.z = -vsiAngle(s.velocity[1] * FPM) * DEG;
      if (heli) {
        rpmNeedle.rotation.z = -rotorAngle((s.rotor?.engine ?? 0) * 100) * DEG;
        rotorNeedle!.rotation.z = -rotorAngle((s.rotor?.rpm ?? 0) * 100) * DEG;
        if (manifoldNeedle) manifoldNeedle.rotation.z = -manifoldAngle(s.rotor?.manifold ?? MAP_LOW) * DEG;
      } else rpmNeedle.rotation.z = -tachAngle(s.power?.rpm ?? 0) * DEG;
      // Fuel not counted (the realistic setting off): the tanks stay full.
      fuelNeedle.rotation.z = -fuelAngle(s.power?.fuel ?? 1) * DEG;
      // The card turns the other way to the aircraft, so the heading sits under the lubber line.
      const course = Math.atan2(fwd[0], fwd[2]); // clockwise from north (+z), rad
      heading.face.rotation.z = course;
      // Babylon scales about the texture's middle: the window's centre shows 0.5 + uOffset.
      compassTexture.uOffset = ((course / DEG + 360) % 360) / 360 - 0.5;
      // How fast that heading changes, from the body's rates, not from the clock between
      // frames: paused, it holds (the rates do), and a slow frame does not jolt it.
      rotateInto(spin, s.orientation, s.rates);
      const level = fwd[0] * fwd[0] + fwd[2] * fwd[2];
      const rate = level > 1e-6 ? spin[1] - fwd[1] * (spin[0] * fwd[0] + spin[2] * fwd[2]) / level : 0;
      turnRate += (rate - turnRate) * Math.min(1, dt / 0.3);
      turnPlane.rotation.z = -Math.max(-1.6, Math.min(1.6, turnRate / STANDARD_RATE)) * STANDARD_BANK;
      // The ball: out to the side the aircraft slides towards (air from that side).
      const slip = speedNow > 3 ? (vx * right[0] + vy * right[1] + vz * right[2]) / speedNow : 0;
      ball.position.x = Math.max(-0.42, Math.min(0.42, slip * 2.5)) * r;
      const pitch = Math.asin(Math.max(-1, Math.min(1, fwd[1])));
      const bank = Math.atan2(-right[1], up[1]); // right wing down: positive
      attitude.face.rotation.z = bank; // banked right, the horizon tilts anticlockwise
      attitude.texture.vOffset = -(pitch / DEG) * ATTITUDE_PER_DEGREE; // nose up: the horizon drops
      const parts = s.parts;
      if (parts) {
        // Full aileron (about 0.3 rad) turns the wheel about 45°; full up elevator pulls 10 cm.
        if (controls) {
          controls.wheel.rotation.z = -(parts.aileronLeft - parts.aileronRight) / 2 * YOKE_TURN;
          controls.yoke.position.z = hubZ + parts.elevator * YOKE_TRAVEL;
        }
        // Rudder positive is left rudder (yaw left): the left pedal forward.
        pedals[0].position.z = pedalZ + parts.rudder * PEDAL_TRAVEL;
        pedals[1].position.z = pedalZ - parts.rudder * PEDAL_TRAVEL;
        // The disc tilts forward and right positive: the stick's top goes the same way.
        if (cyclic) cyclic.rotation.set((parts.discPitch ?? 0) * CYCLIC_LEAN, 0, -(parts.discRoll ?? 0) * CYCLIC_LEAN);
        if (collective) collective.rotation.x = -0.1 - (parts.collective ?? 0) * COLLECTIVE_RAISE; // the front end up
        if (controls) {
          controls.throttleKnob.position.z = front - (1 - (parts.throttle ?? 0)) * KNOB_TRAVEL * w;
          controls.mixtureKnob.position.z = front - (parts.cutoff ? KNOB_TRAVEL * w : 0);
          // The flaps lever slides down its slot, a notch for each of 10°, 20° and 30°.
          controls.flapLever.position.y = flapTop - (parts.flapLever ?? 0) * FLAP_LEVER_TRAVEL * w;
        }
      }
      if (controls) {
        // On one after another; the magnetos off while the engine is stopped (no spark), as
        // a pilot shuts down. Core has no switches of its own: this is all they show.
        shown += dt;
        const step = (SWITCH_OFF - SWITCH_ON) / SWITCH_FLIP * dt;
        for (let i = 0; i < controls.switches.length; i++) {
          const toggle = controls.switches[i];
          const on = shown >= SWITCH_AFTER[i] && !(i === 2 && parts?.cutoff);
          const want = on ? SWITCH_ON : SWITCH_OFF;
          toggle.rotation.x += Math.max(-step, Math.min(step, want - toggle.rotation.x));
        }
      }
    },
    dispose() {
      node.dispose(false, true); // with its own materials and textures
      for (const texture of textures) texture.dispose();
    },
  };
}
