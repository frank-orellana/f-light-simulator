// Looking around: where the view turns from straight ahead, moved by the look controls
// (lookSide, lookUp: a hat, a stick, keys). Held off centre it turns at a steady rate; left
// alone it stays there a moment, then glides back to straight ahead, as chase cameras do in
// most games, or stays turned if the player chose that (profile lookStays). resetView, a new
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

export const isAhead = (look: Look) => look.yaw === 0 && look.pitch === 0;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The look after dt seconds with the controls held at side (right +) and up (up +), -1..1.
 * stays: left alone, it stays turned instead of going back.
 */
export function stepLook(look: Look, side: number, up: number, dt: number, stays = false): Look {
  const turn = (v: number) => (Math.abs(v) > LOOK_DEAD ? Math.max(-1, Math.min(1, v)) * LOOK_RATE * dt : 0);
  const right = turn(side), higher = turn(up);
  if (right || higher) {
    return {
      yaw: wrap(look.yaw + right),
      pitch: Math.max(LOOK_DOWN, Math.min(LOOK_UP, look.pitch + higher)),
      still: 0,
    };
  }
  const still = look.still + dt;
  if (stays || still <= LOOK_STAY) return { ...look, still };
  const left = Math.exp(-LOOK_BACK * dt), yaw = look.yaw * left, pitch = look.pitch * left;
  return Math.hypot(yaw, pitch) < LOOK_AHEAD ? lookAhead() : { yaw, pitch, still };
}
