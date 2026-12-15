// Flying with the mouse: where the pointer is over the game, from the middle of the screen,
// is where a stick would be. Right and left roll; up pushes the nose down and down pulls it
// up, as a stick pushed forward or pulled back. A small dead zone in the middle flies level,
// and the stick is at full throw before the pointer reaches the screen's edge.

/** Share of the half screen, from the middle, that is still centred. */
export const MOUSE_DEAD_ZONE = 0.06;
/** Share of the half screen at which the stick is at full throw. */
export const MOUSE_FULL = 0.8;

const shape = (v: number) => {
  const a = Math.abs(v);
  if (a <= MOUSE_DEAD_ZONE) return 0;
  return Math.sign(v) * Math.min(1, (a - MOUSE_DEAD_ZONE) / (MOUSE_FULL - MOUSE_DEAD_ZONE));
};

/** Roll and pitch for a pointer at (x, y) px in a width × height px game, y down. */
export function mouseStick(x: number, y: number, width: number, height: number): { roll: number; pitch: number } {
  const half = Math.min(width, height) / 2; // the same distance gives the same throw on both axes
  if (half <= 0) return { roll: 0, pitch: 0 };
  return { roll: shape((x - width / 2) / half), pitch: shape((y - height / 2) / half) };
}
