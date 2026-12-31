// A radio's switch as a button to press things in the menus: a gamepad has A for that.

/** A change back this soon is the switch let go, not another press, ms. */
const LET_GO_MS = 500;

/**
 * Whether the switch was pressed since the last read: any flip of one that stays where it is put, and the way in
 * of one that springs back. Read it all the time, so that where it stands as a menu opens is no press.
 */
export class SwitchPress {
  private on: boolean | undefined;
  private at = -Infinity;

  /** value: the switch's raw channel, -1 to 1; undefined without such a switch. */
  read(value: number | undefined, now: number): boolean {
    const on = value === undefined ? undefined : value > 0, was = this.on;
    this.on = on;
    if (on === undefined || was === undefined || on === was || now - this.at < LET_GO_MS) return false;
    this.at = now;
    return true;
  }
}
