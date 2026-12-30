// How the menu's aircraft turns: evenly, or not at all. While the flight behind the menu is made ready, frames are held
// for up to half a second (shaders in Firefox, the map everywhere), so it stands still for that and then turns, slowly at first.

/** rad/s, and the seconds it takes to get to that. */
const SPIN = 0.25, EASE = 0.8;
/** ms it stands still for that at the most: a map that hangs is no reason to stand for ever. */
const LONGEST_REST = 15_000;

/** rests: whether something goes on that would hold its frames. */
export function createTurning(rests: () => boolean) {
  let last = 0, speed = 0, since: number | undefined;
  const resting = (now: number) => {
    if (!rests()) { since = undefined; return false; }
    return now - (since ??= now) < LONGEST_REST;
  };
  return {
    /** How far to turn it in this frame, rad; may: nothing else keeps it still, such as the player's hand. */
    step(now: number, may: boolean): number {
      if (!may || resting(now)) {
        last = speed = 0;
        return 0;
      }
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      speed = Math.min(SPIN, speed + SPIN * dt / EASE);
      return speed * dt;
    },
  };
}
