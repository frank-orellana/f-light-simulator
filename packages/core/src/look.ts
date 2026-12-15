// Looking around: where the view turns from straight ahead, moved by the look controls
// (lookSide, lookUp: a hat, a stick, keys). Held off centre it turns at a steady rate and stays
// where it is left, as panning a camera; resetView, a new view or a reset bring it back.

export interface Look {
  /** Radians right of straight ahead, -π..π: round to the back either way. */
  yaw: number;
  /** Radians up from straight ahead (negative: down). */
  pitch: number;
}

export const lookAhead = (): Look => ({ yaw: 0, pitch: 0 });

/** How fast a control held fully off centre turns the view, rad/s (a quarter turn in 1 s). */
export const LOOK_RATE = Math.PI / 2;
/** How far up and down the view goes, rad. */
export const LOOK_UP = 1.2;
export const LOOK_DOWN = -1.0;
/** How far off centre a control must be: a stick resting a little off moves nothing. */
const LOOK_DEAD = 0.15;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The look after dt seconds of the controls held at side (right +) and up (up +), -1..1. */
export function stepLook(look: Look, side: number, up: number, dt: number): Look {
  const turn = (v: number) => (Math.abs(v) > LOOK_DEAD ? Math.max(-1, Math.min(1, v)) * LOOK_RATE * dt : 0);
  return {
    yaw: wrap(look.yaw + turn(side)),
    pitch: Math.max(LOOK_DOWN, Math.min(LOOK_UP, look.pitch + turn(up))),
  };
}
