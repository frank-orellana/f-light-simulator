// Camera rigs: each one points its own camera for a view. The renderer can run several at
// once (the main view, a picture-in-picture screen, more monitors), each keeping its own
// state, such as the chase camera's smoothing.
import { Camera } from '@babylonjs/core/Cameras/camera';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AirplaneLook } from '@f-light/core/aircraft';
import { groundZoom, type FovView } from '@f-light/core/settings';
import { isAhead, lookAhead, turnedAim, type Look } from '@f-light/core/look';
import type { View } from './views';

/** Layer of meshes only seen from the cockpit view. Babylon's default masks leave it out. */
export const COCKPIT_LAYER = 0x10000000;
/** Layer of meshes every view sees but the cockpit's, such as the windows' outside. */
export const EXTERIOR_LAYER = 0x40000000;
export const DEFAULT_LAYERS = 0x0fffffff;

const DEG = Math.PI / 180;
const AHEAD: Look = lookAhead();
/** The chase view's width at the airplane, in wingspans: the wings and a fifth more. */
const CHASE_WIDTH = 1.2;
/** The same behind a drone or a helicopter: room round it to see where it goes. */
const CHASE_WIDTH_ROTOR = 3;
/** Behind those the camera trails with speed, at most this much of its distance. */
const CHASE_TRAIL = 0.4;
/** Radians per second the chase camera circles a crashed aircraft (a turn in about 12 s). */
const CRASH_ORBIT = 0.5;
/** A full-size cockpit's inner width, m: the size a person sits in. */
const FULL_COCKPIT = 1.1;
/**
 * The player's scale in VR on board (cockpit or onboard view): a model's own little pilot, so
 * an RC airplane's cockpit feels like a real one round the head (the eyes as far apart, and the
 * head moving as far, as the pilot's would). A drone's FPV camera the same, the size of the
 * drone (cockpit.width): the head moved stays at the camera, and the world looks as big as it
 * does to a whoop. Full-size aircraft and the ground keep the player's own size.
 */
export function vrScale(aircraft: AirplaneLook | undefined, view: View): number {
  if (!aircraft || view === 'ground' || view === 'chase') return 1;
  return Math.min(1, Math.max(0.02, aircraft.cockpit.width / FULL_COCKPIT));
}

/** The RC pilot's eyes, beside the runway: the map's (FieldMap.pilot), set by the renderer. */
export const PILOT = new Vector3(0, 1.7, 0);

/**
 * Field of view in radians: the view's own value plus the player's change. Vertical,
 * except onboard, which is horizontal (see fovMode in update).
 */
export function fieldOfView(look: AirplaneLook | undefined, view: Exclude<View, 'ground'>, changeDegrees: number) {
  const own = { cockpit: look?.cockpit.fpv?.fov ?? 1.2, onboard: look?.onboard.fov ?? 1.3, chase: 0.9 }[view];
  return Math.max(0.2, own + changeDegrees * DEG);
}

/** The onboard view's height on the screen, at most, rad: a tall screen would show the tail and the wing's rear edge below. */
const ONBOARD_TALLEST = 1.6;
/** How much narrower the onboard view is, rad, for a screen so tall (aspect: width / height) that it would be higher than that. */
const tooWide = (wide: number, aspect: number) => Math.max(0, wide - 2 * Math.atan(Math.tan(ONBOARD_TALLEST / 2) * aspect));

// The ground view's field of view, vertical, rad. Near the pilot it is about as wide as eyes
// would have it on a screen; it narrows as the aircraft goes away, to keep its span at SEEN of
// the view's height, down to a long lens. Any narrower than needed, and the trees behind look
// close by.
const WIDEST = 0.8, LONG_LENS = 0.18, SEEN = 1 / 22;
export function groundFieldOfView(look: AirplaneLook | undefined, distance: number, changeDegrees: number) {
  const span = look?.span ?? 1.4;
  // The long lens is longer for small aircraft (a whoop), so they stay in sight.
  const longest = LONG_LENS * Math.max(0.12, Math.min(1, span / 1.4));
  const own = Math.max(longest, Math.min(WIDEST, span / SEEN / distance));
  return Math.max(0.01, Math.min(1.4, own / groundZoom(changeDegrees)));
}

export interface CameraRig {
  readonly camera: UniversalCamera;
  /**
   * Points the camera at the aircraft for this view. dt: seconds since the last update;
   * fov: degrees the player added to each view's field of view; crashed: the chase camera
   * circles the aircraft instead of following it; look: where the player turned the view
   * (look.ts): from the cockpit and onboard the head turns, behind it the chase camera goes
   * round the aircraft and up over it. The ground view follows the aircraft, and the look aims
   * it off the aircraft by those angles.
   */
  update(view: View, dt: number, fov: Record<FovView, number>, crashed?: boolean, look?: Look, shake?: number, landed?: boolean, headset?: boolean): void;
  /**
   * Immersive VR (xr.ts): puts the headset's seat for this view, the place the head moves
   * from. Ground: the pilot's eyes, level, facing where the aircraft was when the view began
   * or was recentred (the seat never turns by itself: the player turns their head). Cockpit
   * and onboard: the view's eye on the aircraft, turning with it, without the look or the shake.
   * Chase (only the controller lesson's, docs/TRAINING.md): the comfort chase, behind and
   * above the aircraft, following where it goes but never turning; once the aircraft has
   * turned far from the seat's heading, a cut puts the seat behind it again.
   * recentre: face the aircraft again from the ground, or cut behind it in the chase.
   * Returns the player's scale there (vrScale): on board a model, the size of its pilot.
   * dt: seconds since the last seat, for the chase's smooth follow.
   */
  seat(node: TransformNode, view: View, recentre?: boolean, dt?: number): number;
}

/** VR's comfort chase: behind the aircraft by this many spans (at least VR_CHASE_MIN m), near
 *  enough to look as large as on the flat screen, this far above it (m; behind a big one more,
 *  VR_CHASE_SLOPE of the way back, or its elevator and ailerons are seen edge-on). It eases changes of speed over
 *  VR_CHASE_EASE s, without trailing behind at a steady one; it cuts behind it again once it has
 *  turned VR_CHASE_TURN from the seat's heading or jumped VR_CHASE_JUMP m (a scene's start). Behind an
 *  aircraft smaller than a metre the player is as small in proportion: a whoop would be a speck. */
const VR_CHASE_BACK = 1.3, VR_CHASE_MIN = 1.3, VR_CHASE_UP = 0.35, VR_CHASE_SLOPE = 0.19, VR_CHASE_EASE = 0.15, VR_CHASE_TURN = Math.PI / 3, VR_CHASE_JUMP = 10;
/** The near plane where nothing comes close, m: under the chase camera, never lower than 0.3 m, the ground still shows. */
const FARTHEST_NEAR = 0.25;
/** The nearest a drone's own parts pass its FPV camera, m: they are drawn from here on (ownDepth.ts). */
export const OWN_NEAR = 0.01;
/**
 * Far past the haze's end (scene.ts, 11.5 km). The ground is pushed back in depth by up to some 50 of
 * the buffer's steps (worldTerrain.ts, zOffset), to lie under what stands on it, and past the far end they all come
 * to the same depth: with 12 km here and a near plane of 0.05 m that began at 7.5 km, and the hazy
 * ground behind a hill showed through it. The near plane alone decides how fine the steps are.
 */
export const FAR_END = 60_000;
/**
 * The near plane of a drone's FPV camera in flight, m: at 1 cm the ground past about 4 km had no depth
 * left. Low down it comes in to this share of the height above the ground, which nothing seen of the
 * ground is nearer than, however the drone is turned (the picture's corners look 66 degrees aside).
 * Landed or crashed it comes in by this step at a time until nothing solid reaches past it: at 1 cm a hill 7 km
 * away has holes, at 2 cm none.
 */
const FPV_NEAR = 0.05, FPV_NEAR_SHARE = 0.4, FPV_NEAR_STEP = 0.7;
/** How long the near plane found on the ground is kept, s, and how little the lens moves (m) and turns (quaternion) meanwhile. */
const RESTED_KEPT = 0.5, RESTED_STILL = 0.001;
/** Whether a place, world axes, is inside something solid: a wall, a gate, a tree. */
export type SolidAt = (x: number, y: number, z: number) => boolean;
/** The height of what one stands on there: the ground, a roof, a deck, a tunnel's road; the highest that is not above `below`. */
export type FloorAt = (x: number, z: number, below?: number) => number;
/** How fast the chase camera goes back to its own distance after something was in its way, 1/s. */
const CHASE_BACK = 3;
/** The most a buffet turns the view on board, rad (about 0.6°). */
const SHAKE = 0.01;

/** A camera following plane; look() is the aircraft shown, if any; floorAt: what the chase stays above; solidAt: what it stays out of under a roof, and how near a drone's FPV camera draws. */
export function createCameraRig(
  scene: Scene, plane: TransformNode, look: () => AirplaneLook | undefined, name = 'camera',
  floorAt: FloorAt = () => 0, solidAt: SolidAt = () => false,
): CameraRig {
  const camera = new UniversalCamera(name, PILOT.clone(), scene);
  camera.minZ = 0.05;
  camera.maxZ = FAR_END;
  camera.inputs.clear(); // the sim drives the camera

  /** Free camera at from, looking at target, horizon level. */
  function lookAt(from: Vector3, target: Vector3) {
    camera.rotationQuaternion = null;
    camera.updateUpVectorFromRotation = false;
    camera.upVector.set(0, 1, 0);
    camera.position.copyFrom(from);
    camera.setTarget(target);
  }

  const aim = new Vector3();
  /** Camera fixed to the aircraft at a body-frame offset, tilted down by pitchDown (rad). */
  let shakeTime = 0;
  /** The camera's turn on board (from the ground and behind it has none), and one to turn it by: kept, nothing new each frame. */
  const mountTurn = new Quaternion(), turnBy = new Quaternion();
  function mounted(eye: readonly [number, number, number], pitchDown: number, look: Look) {
    Vector3.TransformCoordinatesFromFloatsToRef(eye[0], eye[1], eye[2], plane.computeWorldMatrix(true), camera.position);
    // Multiplied in the aircraft's own frame: the head turns first, then tilts.
    plane.rotationQuaternion!.multiplyToRef(Quaternion.RotationAxisToRef(Vector3.UpReadOnly, look.yaw, turnBy), mountTurn);
    mountTurn.multiplyToRef(Quaternion.RotationAxisToRef(Vector3.RightReadOnly, pitchDown - look.pitch, turnBy), mountTurn);
    camera.rotationQuaternion = mountTurn;
    camera.updateUpVectorFromRotation = true; // bank with the aircraft
  }

  /**
   * How far behind an airplane the chase camera sits: the wings and a fifth more across the
   * screen at the view's own field of view (the player's change widens it), in landscape or
   * portrait, never closer than 1.3 lengths, so the tail does not fill the view. A drone or
   * a helicopter, of any size, takes a third of the width, more in portrait.
   */
  function chaseDistance(look: AirplaneLook) {
    const rotor = look.quad || look.heli, aspect = camera.getEngine().getAspectRatio(camera);
    const halfWidth = Math.tan(fieldOfView(look, 'chase', 0) / 2) * (rotor ? Math.max(1, aspect) : aspect);
    const spans = rotor ? CHASE_WIDTH_ROTOR : CHASE_WIDTH;
    return Math.max((spans * look.span) / (2 * halfWidth), 1.3 * look.length);
  }

  // Chase camera: smoothed, follows the heading only, so pitch and roll show on the model.
  // Its offset is what glides, so it swings round in turns but does not fall behind with
  // speed; behind drones and helicopters it trails a little, so moving off and stopping show.
  const chaseOffset = new Vector3();
  const chaseAt = new Vector3();
  /** Where a spot gliding after the aircraft would be, from it; and the aircraft a frame ago. */
  const trail = new Vector3(), trailed = new Vector3(), planeWas = new Vector3();
  const heading = new Vector3(0, 0, 1);
  /** How much of its distance the camera has: less where a tunnel's wall or a bridge's deck is in the way. */
  let room = 1;
  /** How far a roof holds it down, m. */
  let lowered = 0;
  /**
   * The camera's height at this share of its way from the aircraft, over the ground by `clear`; undefined: something is there.
   * Where there is a roof over it (a tunnel, a deck, an overhang) it stays under that, as the aircraft does. covered: so is the aircraft.
   */
  function heightThere(share: number, clear: number, covered: boolean): number | undefined {
    const { x: px, y: py, z: pz } = plane.position, x = px + (chaseAt.x - px) * share, z = pz + (chaseAt.z - pz) * share, y = py + (chaseAt.y - py) * share;
    const top = floorAt(x, z);
    if (!covered && y >= top + clear) return y;
    const floor = floorAt(x, z, py);
    if (floor >= top) return covered && top > py ? undefined : Math.max(y, top + clear);
    // Up from the aircraft's height, or the floor's, as far as nothing is in the way.
    const low = Math.max(Math.min(y, py), floor + clear), high = Math.max(y, low);
    if (solidAt(x, low, z)) return covered ? undefined : y;
    let free = low, step = Math.max(clear, (high - low) / 12);
    while (free < high && !solidAt(x, Math.min(high, free + step) + clear, z)) free = Math.min(high, free + step);
    if (free < high) for (let i = 0; i < 10; i++) if (!solidAt(x, free + (step /= 2) + clear, z)) free += step;
    return Math.min(free, high);
  }
  /** Puts the camera where there is room for it: nearer the aircraft where there is not. */
  function keepClear(clear: number, dt: number) {
    const covered = floorAt(plane.position.x, plane.position.z) > plane.position.y + clear;
    room = Math.min(1, room + (1 - room) * (1 - Math.exp(-CHASE_BACK * dt)) + 1e-4);
    let y = heightThere(room, clear, covered);
    if (y === undefined) {
      let open = 0, shut = room;
      for (let i = 0; i < 12; i++) {
        const half = (open + shut) / 2, there = heightThere(half, clear, covered);
        if (there === undefined) shut = half;
        else { open = half; y = there; }
      }
      room = Math.max(open, 0.05);
    }
    const { x: px, y: py, z: pz } = plane.position, x = px + (chaseAt.x - px) * room, z = pz + (chaseAt.z - pz) * room, wanted = py + (chaseAt.y - py) * room;
    y ??= py + clear;
    // From under a roof it rises slowly, not at once.
    lowered = Math.max(wanted - y, lowered * Math.exp(-CHASE_BACK * dt));
    if (lowered > 0.001) y = Math.max(wanted - lowered, Math.min(y, floorAt(x, z, py) + clear));
    chaseAt.set(x, y, z);
  }
  const flat = new Vector3(), side = new Vector3(), goal = new Vector3(), chaseTarget = new Vector3();
  let chasing = false;
  function chase(dt: number, look: AirplaneLook, crashed: boolean, turn: Look) {
    if (crashed && chasing) {
      // Round the wreck, slowly: the heading turns instead of following the aircraft.
      const a = CRASH_ORBIT * dt, c = Math.cos(a), s = Math.sin(a);
      heading.set(heading.x * c + heading.z * s, 0, heading.z * c - heading.x * s);
    } else {
      Vector3.TransformNormalFromFloatsToRef(0, 0, 1, plane.computeWorldMatrix(true), flat);
      flat.y = 0;
      if (flat.lengthSquared() > 0.01) heading.copyFrom(flat.normalize()); // keep it when going straight up or down
    }
    // Nearer or farther than the look's own distance, at the same angle and framing.
    const distance = chaseDistance(look);
    const scale = distance / look.chase.distance;
    // Looking round: the camera goes round the aircraft by the look's yaw, and up over it (or
    // down under it) by its pitch, at the same distance.
    const c = Math.cos(turn.yaw), s = Math.sin(turn.yaw);
    side.set(heading.x * c + heading.z * s, 0, heading.z * c - heading.x * s);
    const up = Math.cos(turn.pitch);
    side.scaleToRef(-distance * up, goal);
    goal.y = look.chase.height * scale + distance * Math.sin(turn.pitch);
    // Snap after a reset or a view change, glide otherwise.
    trail.addInPlace(planeWas).subtractInPlace(plane.position);
    planeWas.copyFrom(plane.position);
    if (!chasing || trail.length() > 30) {
      chaseOffset.copyFrom(goal);
      room = 1;
      lowered = 0;
      trail.setAll(0);
    } else {
      const ease = 1 - Math.exp(-5 * dt);
      Vector3.LerpToRef(chaseOffset, goal, ease, chaseOffset);
      trail.scaleInPlace(1 - ease);
      // Round the aircraft, not across: a turn does not bring it nearer.
      const across = Math.hypot(chaseOffset.x, chaseOffset.z);
      const round = distance * up;
      if (across > 0.01) { chaseOffset.x *= round / across; chaseOffset.z *= round / across; }
    }
    plane.position.addToRef(chaseOffset, chaseAt);
    if (look.quad || look.heli) {
      const most = CHASE_TRAIL * distance;
      chaseAt.addInPlace(trail.scaleToRef(most / (most + trail.length()), trailed));
    }
    keepClear(Math.min(0.3, look.chase.height * scale), dt);
    camera.minZ = Math.min(FARTHEST_NEAR, distance / 5); // a whoop is a few centimetres away
    chasing = true;
    lookAt(chaseAt, side.scaleToRef(look.length * scale * up, chaseTarget).addInPlace(plane.position));
  }

  /** Whether something solid reaches between the lens and a near plane there: a wall the drone leans on would be seen through. */
  const corner = new Vector3();
  function touches(near: number) {
    const up = Math.tan(camera.fov / 2), across = up * camera.getEngine().getAspectRatio(camera), { x, y, z } = camera.position;
    for (let share = 1.2; share > 0; share -= 0.6) {
      const ahead = near * share;
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          corner.set(i * across * ahead, j * up * ahead, ahead).applyRotationQuaternionInPlace(camera.rotationQuaternion!);
          if (solidAt(x + corner.x, y + corner.y, z + corner.z)) return true;
        }
      }
    }
    return false;
  }

  /** restingNear's last answer, where the lens was and how it was turned then, and its age, s. */
  const restedAt = new Vector3(), restedTurn = new Quaternion();
  let restedNear = OWN_NEAR, restedFor = Infinity;
  /**
   * The near plane of a drone that lies or stands: as far out as nothing solid is before it. It takes up to some
   * 40 looks at the world, so it is kept while the lens stays where it is, and looked at again now and then, as
   * ground, paving and buildings may load meanwhile.
   */
  function restingNear(dt: number) {
    const turn = camera.rotationQuaternion!;
    restedFor += dt;
    if (restedFor > RESTED_KEPT || !restedAt.equalsWithEpsilon(camera.position, RESTED_STILL) || !restedTurn.equalsWithEpsilon(turn, RESTED_STILL)) {
      let near = FPV_NEAR;
      while (near > OWN_NEAR && touches(near)) near *= FPV_NEAR_STEP;
      restedNear = Math.max(near, OWN_NEAR);
      restedAt.copyFrom(camera.position);
      restedTurn.copyFrom(turn);
      restedFor = 0;
    }
    return restedNear;
  }

  /**
   * shake: a wing's buffet, 0..1 (core buffetOf): the views on board shake with it, up to
   * SHAKE rad, at a few uneven beats a second so it reads as buffeting, not a wobble.
   * headset: the picture is a headset's, whose eyes look another way than this camera.
   */
  function update(view: View, dt: number, fov: Record<FovView, number>, crashed = false, turn: Look = AHEAD, shake = 0, landed = false, headset = false) {
    shakeTime += dt;
    if (view !== 'chase') chasing = false;
    camera.layerMask = DEFAULT_LAYERS | (view === 'cockpit' ? COCKPIT_LAYER : EXTERIOR_LAYER);
    camera.fovMode = view === 'onboard' ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    const aircraft = look();
    // As far out as the view allows: the nearer it is, the less far off the depth buffer can tell two
    // surfaces apart, and they flicker. A drone's FPV camera sits a few centimetres behind its front
    // ducts, which show in the picture as on the real one; an RC cockpit is as small.
    const cockpit = view === 'cockpit' ? aircraft?.cockpit : undefined;
    camera.minZ = cockpit?.fpv ? OWN_NEAR : cockpit?.cabin ? 0.15 : view === 'onboard' ? 0.02 : view === 'cockpit' ? 0.05 : FARTHEST_NEAR;
    if (view === 'ground' || !aircraft) {
      // Standing beside the runway (an RC pilot or a spectator), eyes following the aircraft, or
      // as far off it as the player turned them. Not in a headset, whose player turns their head.
      const off = view === 'ground' && !headset && !isAhead(turn);
      const { x, y, z } = plane.position;
      lookAt(PILOT, off ? turnedAim(x - PILOT.x, y - PILOT.y, z - PILOT.z, turn, aim).addInPlace(PILOT) : plane.position);
      camera.fov = groundFieldOfView(aircraft, Vector3.Distance(camera.position, plane.position), fov.ground);
      return;
    }
    if (view === 'cockpit') {
      mounted(aircraft.cockpit.eye, -(aircraft.cockpit.fpv?.tilt ?? 0), turn);
      if (cockpit?.fpv && (landed || crashed)) {
        // What it stands on or leans on is near, perhaps a roof. A head turns to where this camera does not look: 1 cm.
        camera.minZ = headset ? OWN_NEAR : restingNear(dt);
      } else if (cockpit?.fpv) {
        const { x, y, z } = camera.position;
        const near = Math.min(FPV_NEAR, FPV_NEAR_SHARE * (y - floorAt(x, z, y)));
        camera.minZ = near <= OWN_NEAR || touches(near) ? OWN_NEAR : near;
      }
    }
    // Between the wings, as people mount one: shows the nose and both wings, not the tail.
    else if (view === 'onboard') mounted(aircraft.onboard.eye, aircraft.onboard.pitchDown, turn);
    else chase(dt, aircraft, crashed, turn);
    if (shake > 0 && view !== 'chase') {
      const t = shakeTime, a = SHAKE * shake;
      Quaternion.RotationYawPitchRollToRef(a * 0.5 * Math.sin(t * 61), a * (Math.sin(t * 53) + 0.6 * Math.sin(t * 97)) / 1.6, a * Math.sin(t * 79), turnBy);
      mountTurn.multiplyToRef(turnBy, mountTurn);
    }
    camera.fov = fieldOfView(aircraft, view, fov[view]);
    if (view === 'onboard' && name === 'camera') camera.fov = Math.max(0.2, camera.fov - tooWide(aircraft.onboard.fov, scene.getEngine().getAspectRatio(camera)));
  }

  let seatView: View | null = null;
  let seatYaw = 0;
  let chaseYaw = 0;
  const seatEye = new Vector3(), planeAngles = new Vector3();
  /** The comfort chase's spot a frame ago, and how fast it moves (smoothed, m/s). */
  const seatWas = new Vector3(), seatSpeed = new Vector3(), seatMoved = new Vector3();
  /** Where the comfort chase sits, behind the aircraft in the seat's own heading (chaseYaw). */
  function chaseSpot(aircraft: AirplaneLook | undefined, scale: number, out: Vector3) {
    const back = Math.max(VR_CHASE_BACK * (aircraft?.span ?? 1), VR_CHASE_MIN * scale);
    return out.set(plane.position.x - Math.sin(chaseYaw) * back, plane.position.y + Math.max(VR_CHASE_UP * scale, VR_CHASE_SLOPE * back), plane.position.z - Math.cos(chaseYaw) * back);
  }

  function seat(node: TransformNode, view: View, recentre = false, dt = 1 / 72) {
    node.rotationQuaternion ??= Quaternion.Identity();
    const aircraft = look();
    if (view === 'chase') {
      const heading = plane.rotationQuaternion!.toEulerAnglesToRef(planeAngles).y;
      const turned = Math.abs(Math.atan2(Math.sin(heading - chaseYaw), Math.cos(heading - chaseYaw)));
      const cut = recentre || seatView !== 'chase' || turned > VR_CHASE_TURN;
      if (cut) chaseYaw = heading;
      seatView = view;
      const scale = Math.min(1, aircraft?.span ?? 1);
      chaseSpot(aircraft, scale, seatEye);
      seatEye.subtractToRef(seatWas, seatMoved);
      seatWas.copyFrom(seatEye);
      // A cut jumps there; otherwise the seat eases after the aircraft (no turn: comfortable).
      if (cut || seatMoved.length() > VR_CHASE_JUMP) {
        node.position.copyFrom(seatEye);
        // Turned in flight: as fast as before. Put somewhere else: from rest.
        if (recentre || seatMoved.length() > VR_CHASE_JUMP) seatSpeed.setAll(0);
      } else if (dt > 0) {
        const ease = 1 - Math.exp(-dt / VR_CHASE_EASE);
        Vector3.LerpToRef(seatSpeed, seatMoved.scaleInPlace(1 / dt), ease, seatSpeed);
        // Easing alone would trail by its time's worth of flying (2 m at 15 m/s): aim ahead by it.
        seatEye.addInPlace(seatMoved.copyFrom(seatSpeed).scaleInPlace(dt * (1 - ease) / ease));
        Vector3.LerpToRef(node.position, seatEye, ease, node.position);
      }
      Quaternion.RotationYawPitchRollToRef(chaseYaw, 0, 0, node.rotationQuaternion);
      return scale;
    }
    if (view === 'ground' || !aircraft) {
      if (recentre || view !== seatView) seatYaw = Math.atan2(plane.position.x - PILOT.x, plane.position.z - PILOT.z);
      seatView = view;
      node.position.copyFrom(PILOT);
      Quaternion.RotationYawPitchRollToRef(seatYaw, 0, 0, node.rotationQuaternion);
      return 1;
    }
    seatView = view;
    const mount = aircraft.cockpit;
    // A drone's FPV camera keeps its tilt, as goggles show it.
    const pitchDown = -(aircraft.cockpit.fpv?.tilt ?? 0);
    plane.computeWorldMatrix(true);
    Vector3.TransformCoordinatesFromFloatsToRef(mount.eye[0], mount.eye[1], mount.eye[2], plane.getWorldMatrix(), seatEye);
    node.position.copyFrom(seatEye);
    plane.rotationQuaternion!.multiplyToRef(Quaternion.RotationAxisToRef(Vector3.RightReadOnly, pitchDown, turnBy), node.rotationQuaternion);
    return vrScale(aircraft, view);
  }

  return { camera, update, seat };
}
