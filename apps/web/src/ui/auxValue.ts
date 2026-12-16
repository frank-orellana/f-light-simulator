import { AUX_CONTROLS, type AuxName } from '@f-light/core/input';
import { assistFromSwitch } from '@f-light/core/assist';
import { t } from '../i18n';

/** How to move an input to assign it to a switch or lever: one that works both ways from its
 *  middle (look around, trim) starts with the way that counts as positive. */
export const assignPrompt = (name: AuxName) => (name in t.assignWays
  ? t.assignWay(t.auxControls[name], t.assignWays[name as keyof typeof t.assignWays]) : t.assignHelp(t.auxControls[name]));

/** A switch or lever's value as the player thinks of it: the flight mode's level, "2 of 3"
 *  for a switch, a percentage for a lever, with its way for one that works both ways ("Left 60%").
 *  undefined: not assigned. */
export function auxValue(name: AuxName, v: number | undefined): string {
  if (v === undefined) return t.notAssigned;
  const spec = AUX_CONTROLS[name];
  if (name === 'flightMode') return t.assists[assistFromSwitch(v, 'trainer')].name;
  if (name in t.auxWays) {
    const both = name as keyof typeof t.auxWays;
    const percent = Math.round(Math.abs(v) * 100);
    return percent ? t.auxWay(t.auxWays[both][v < 0 ? 0 : 1], t.graphics.percent(percent)) : t.auxMiddle[both];
  }
  return spec.kind === 'switch' ? t.switchPosition(v + 1, spec.positions) : t.graphics.percent(Math.round(v * 100));
}
