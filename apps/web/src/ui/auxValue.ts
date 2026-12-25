import { AUX_CONTROLS, type AuxName, type ControlName, type InputName, type Mapping } from '@f-light/core/input';
import { assistFromSwitch } from '@f-light/core/assist';
import { VIEWS } from '../render/views';
import { t } from '../i18n';

/** How to move an input to assign it to a switch or lever: one that works both ways from its
 *  middle (look around, trim) starts with the way that counts as positive. */
export const assignPrompt = (name: AuxName) => (name in t.assignWays
  ? t.assignWay(t.auxControls[name], t.assignWays[name as keyof typeof t.assignWays]) : t.assignHelp(t.auxControls[name]));

/** What a switch's two positions do: the gear up or down, the motors off or armed. */
function twoStates(name: AuxName, press: boolean): readonly string[] {
  const s = t.auxStates;
  return name in s ? s[name as keyof typeof s] : press ? s.press : s.other;
}

/** What one input does for a control: only its own way where another button does the other (flaps up). */
export function inputDoes(mapping: Mapping, name: InputName, channel: number): string {
  if (!(name in t.auxControls)) return t.controls[name as ControlName];
  const b = mapping[name], ways = name in t.buttonWays ? t.buttonWays[name as keyof typeof t.buttonWays] : null;
  if (!ways || !b?.opposite) return t.auxControls[name as AuxName];
  return ways[(b.channel === channel) === (b.sign !== -1) ? 1 : 0];
}

/** A switch or lever's value as the player thinks of it: the flight mode's level, "Armed"
 *  for a switch, a percentage for a lever, with its way for one that works both ways ("Left 60%").
 *  undefined: not assigned. */
export function auxValue(name: AuxName, v: number | undefined): string {
  if (v === undefined) return t.notAssigned;
  const spec = AUX_CONTROLS[name];
  if (name === 'flightMode') return t.assists[assistFromSwitch(v, 'trainer')].name;
  if (name === 'view') return t.views[VIEWS[v] ?? VIEWS[0]]; // each press moves on
  if (name in t.auxWays) {
    const both = name as keyof typeof t.auxWays;
    const percent = Math.round(Math.abs(v) * 100);
    return percent ? t.auxWay(t.auxWays[both][v < 0 ? 0 : 1], t.graphics.percent(percent)) : t.auxMiddle[both];
  }
  if (spec.kind === 'switch' && spec.positions === 2) return twoStates(name, 'press' in spec)[v ? 1 : 0];
  return spec.kind === 'switch' ? t.switchPosition(v + 1, spec.positions) : t.graphics.percent(Math.round(v * 100));
}
