// How the menu's aircraft turns: evenly, or not at all. While the flight behind the menu is made ready, frames are held
// for up to half a second (shaders in Firefox, the map everywhere), so it stands still for that and then turns, slowly at first.

/** rad/s, and the seconds it takes to get to that. */
const SPIN = 0.25, EASE = 0.8;
/** ms it stands still for that at the most: a map that hangs is no reason to stand for ever. */
const LONGEST_REST = 15_000;
/** The last of that work is still on the GPU then: it waits for so many frames in a row that took no longer than that, ms, and no longer in all.
 * It is drawn meanwhile: a page that draws nothing has all its frames in time, and the first picture then waited 0.25 s for that work. */
const CALM = 4, IN_TIME = 34, LONGEST_CALMING = 700;

/** rests: whether something goes on that would hold its frames. */
export function createTurning(rests: () => boolean) {
  let last = 0, speed = 0, since: number | undefined, before = 0, calm = 0, over: number | undefined;
  const resting = (now: number) => {
    const took = now - before;
    before = now;
    if (rests()) {
      over = undefined;
      return now - (since ??= now) < LONGEST_REST;
    }
    if (since === undefined || (over === undefined && now - since >= LONGEST_REST)) { since = undefined; return false; } // it turns already
    if (over === undefined) { over = now; calm = 0; } else calm = took > IN_TIME ? 0 : calm + 1;
    if (calm < CALM && now - over < LONGEST_CALMING) return true;
    since = over = undefined;
    return false;
  };
  return {
    /** Whether it waits for frames in time, and so is to be drawn though it stands still. */
    calming: () => over !== undefined,
    /** How far to turn it in this frame, rad; may: nothing else keeps it still, such as the player's hand. */
    step(now: number, may: boolean): number {
      if (!may || resting(now)) {
        last = speed = 0;
        if (!may) over = undefined; // not drawn for that under the settings
        return 0;
      }
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      speed = Math.min(SPIN, speed + SPIN * dt / EASE);
      return speed * dt;
    },
  };
}
