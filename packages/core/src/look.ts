// Looking around: where the view turns from straight ahead, moved by the look controls
// (lookSide, lookUp: a hat, a stick, keys). Held off centre it turns at a steady rate; left
// alone it stays there a moment, then glides back to straight ahead, as chase cameras do in
// most games; or, as the player chooses (profile lookMode), stays turned, or snaps to quick
// views as in MSFS (left, right, back) and back to the front once let go. resetView, a new
// view or a reset bring it back at once.

export interface Look {
  /** Radians right of straight ahead, -π..π: round to the back either way. */
  yaw: number;
  /** Radians up from straight ahead (negative: down). */
  pitch: number;
  /** Seconds since the controls last turned it. */
  still: number;
}

export const lookAhead = (): Look => ({ yaw: 0, pitch: 0, still: 0 });

/** How fast a control held fully off centre turns the view, rad/s (a quarter turn in 1 s). */
export const LOOK_RATE = Math.PI / 2;
/** The vertical field of view of a normal view, rad (the chase view's own): see stepLook's lens. */
export const NORMAL_FOV = 0.9;
/** How far up and down the view goes, rad. */
export const LOOK_UP = 1.2;
export const LOOK_DOWN = -1.0;
/** How far off centre a control must be: a stick resting a little off moves nothing. */
const LOOK_DEAD = 0.15;
/** How long the view stays where it was turned before it goes back, s. */
export const LOOK_STAY = 3;
/** How fast it glides back: the share of the way left falls by this rate, 1/s. */
const LOOK_BACK = 4;
/** Nearer than this to straight ahead it is there, rad. */
const LOOK_AHEAD = 0.002;

/**
 * How the look controls move the view: back (turn it, and 3 s after it is let go it glides
 * back), stay (turn it, and it stays), quick (MSFS quick views: held, it snaps to the side,
 * the back or up; let go, it is straight ahead again).
 */
export const LOOK_MODES = ['back', 'stay', 'quick'] as const;
export type LookMode = typeof LOOK_MODES[number];
/** How far up a quick view looks, rad. */
export const QUICK_UP = 0.6;

export const isAhead = (look: Look) => look.yaw === 0 && look.pitch === 0;

interface Point { x: number; y: number; z: number }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The look turned by hand (a finger dragged over the picture), by these angles: right and up, rad. */
export const turnLook = (look: Look, right: number, up: number): Look => ({
  yaw: wrap(look.yaw + right), pitch: Math.max(LOOK_DOWN, Math.min(LOOK_UP, look.pitch + up)), still: 0,
});

/** How near straight up or down an aim turned by the look goes, rad: past it the horizon would flip. */
const STEEPEST = 1.55;

/**
 * The line of sight (x, y, z) from the eyes, turned by the look: right and up by its angles, the
 * horizon level, never past straight up or down, as long as before. Fills out and returns it.
 */
export function turnedAim<T extends Point>(x: number, y: number, z: number, look: Look, out: T): T {
  const flat = Math.hypot(x, z), far = Math.hypot(flat, y);
  const yaw = Math.atan2(x, z) + look.yaw;
  const pitch = Math.max(-STEEPEST, Math.min(STEEPEST, Math.atan2(y, flat) + look.pitch));
  out.x = far * Math.cos(pitch) * Math.sin(yaw);
  out.y = far * Math.sin(pitch);
  out.z = far * Math.cos(pitch) * Math.cos(yaw);
  return out;
}

/**
 * How far a drag of x, y px (right and down positive) turns a view that stands in one spot, right
 * and up, rad, so that the picture stays under the finger whatever its lens: fov its vertical
 * field of view (rad), height the picture's (px), pitch where it looks (rad: near straight up or
 * down the same turn moves the picture less, so it turns more). Dragged left, it turns right.
 */
export function dragAim(x: number, y: number, fov: number, height: number, pitch: number) {
  const perPixel = 2 * Math.tan(fov / 2) / height;
  return { right: -x * perPixel / Math.max(0.3, Math.cos(pitch)), up: y * perPixel };
}

/** A quick view: side and up held past the dead zone pick it; nothing held is straight ahead. */
function quickView(side: number, up: number): Look {
  const s = Math.abs(side) > LOOK_DEAD ? Math.sign(side) : 0;
  const u = Math.abs(up) > LOOK_DEAD ? Math.sign(up) : 0;
  if (!s && !u) return lookAhead();
  if (u < 0) return { yaw: s ? s * 0.75 * Math.PI : Math.PI, pitch: 0, still: 0 }; // back, or back over a shoulder
  if (u > 0) return { yaw: s * Math.PI / 4, pitch: QUICK_UP, still: 0 }; // up, or up and to one side
  return { yaw: s * Math.PI / 2, pitch: 0, still: 0 };
}

/**
 * The look after dt seconds with the controls held at side (right +) and up (up +), -1..1,
 * in the player's look mode. lens: given for a view that aims off what it follows (the RC view),
 * its vertical field of view (rad): a narrower one than normal turns more slowly, to cross the
 * picture in the same time, and quick views, which would throw the aircraft out of it, act as back.
 */
export function stepLook(look: Look, side: number, up: number, dt: number, mode: LookMode = 'back', lens?: number): Look {
  if (mode === 'quick' && lens === undefined) return quickView(side, up);
  const stays = mode === 'stay';
  const rate = LOOK_RATE * (lens === undefined ? 1 : Math.min(1, lens / NORMAL_FOV));
  const turn = (v: number) => (Math.abs(v) > LOOK_DEAD ? Math.max(-1, Math.min(1, v)) * rate * dt : 0);
  const right = turn(side), higher = turn(up);
  if (right || higher) {
    return turnLook(look, right, higher);
  }
  const still = look.still + dt;
  if (stays || still <= LOOK_STAY) return { ...look, still };
  const left = Math.exp(-LOOK_BACK * dt), yaw = look.yaw * left, pitch = look.pitch * left;
  return Math.hypot(yaw, pitch) < LOOK_AHEAD ? lookAhead() : { yaw, pitch, still };
}

/**
 * Which way a drag turns a camera that goes round the aircraft (the chase view). What is beyond the
 * aircraft goes along with the finger, and what is nearer goes against it: a drag begun on ground
 * nearer than the aircraft, along the level, turns the other way. In flight the ground below the
 * aircraft in the picture is mostly far beyond it. eye: the camera; sight: the line of sight through
 * where the drag began, of any length; ground: its height under the aircraft, taken as flat.
 */
export function orbitSign(eye: Point, sight: Point, aircraft: Point, ground: number): 1 | -1 {
  const height = eye.y - ground, x = aircraft.x - eye.x, z = aircraft.z - eye.z;
  // Where the sight meets the ground is height / -sight.y of it away: is that short of the aircraft?
  return height > 0 && sight.y < 0 && height * (sight.x * x + sight.z * z) < -sight.y * (x * x + z * z) ? -1 : 1;
}
