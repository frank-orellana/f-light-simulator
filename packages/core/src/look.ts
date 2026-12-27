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

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The look turned by hand (a finger dragged over the picture), by these angles: right and up, rad. */
export const turnLook = (look: Look, right: number, up: number): Look => ({
  yaw: wrap(look.yaw + right), pitch: Math.max(LOOK_DOWN, Math.min(LOOK_UP, look.pitch + up)), still: 0,
});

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
 * in the player's look mode.
 */
export function stepLook(look: Look, side: number, up: number, dt: number, mode: LookMode = 'back'): Look {
  if (mode === 'quick') return quickView(side, up);
  const stays = mode === 'stay';
  const turn = (v: number) => (Math.abs(v) > LOOK_DEAD ? Math.max(-1, Math.min(1, v)) * LOOK_RATE * dt : 0);
  const right = turn(side), higher = turn(up);
  if (right || higher) {
    return turnLook(look, right, higher);
  }
  const still = look.still + dt;
  if (stays || still <= LOOK_STAY) return { ...look, still };
  const left = Math.exp(-LOOK_BACK * dt), yaw = look.yaw * left, pitch = look.pitch * left;
  return Math.hypot(yaw, pitch) < LOOK_AHEAD ? lookAhead() : { yaw, pitch, still };
}
