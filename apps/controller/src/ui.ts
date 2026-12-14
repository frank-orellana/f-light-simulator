// Small shared bits of the manager's look.
import type { ControllerType } from '@f-light/core/profile';
import { AUX_GROUP_NAMES, AUX_GROUPS, auxGroup, type AuxGroup } from '@f-light/core/auxGroups';
import { CONTROL_NAMES, type AuxName, type InputName } from '@f-light/core/input';
import { t } from '@web/i18n';

/** A glyph per controller type, for cards and headers. */
export const TYPE_ICON: Record<ControllerType, string> = { radio: '📡', gamepad: '🎮', flightstick: '🕹️', yoke: '✈️', wheel: '🛞' };

/** Where a value sits on a channel's -1..1 range, as a bar from the middle (axes) or the left (buttons). */
export function meter(value: number, button: boolean): { left: string; width: string } {
  const v = Math.max(-1, Math.min(1, value));
  if (button) return { left: '0%', width: `${Math.round(Math.max(0, v) * 100)}%` };
  const from = Math.min(0, v), to = Math.max(0, v);
  return { left: `${Math.round((from + 1) * 50)}%`, width: `${Math.max(2, Math.round((to - from) * 50))}%` };
}

// Default actions by aircraft, as the game's controller setup groups them (core auxGroups.ts):
// the sticks fly every aircraft; each switch or lever belongs to one group, so the same input
// can drive flaps on airplanes and turtle mode on drones.
export type ActionGroup = 'sticks' | AuxGroup;
const isStick = (n: InputName) => (CONTROL_NAMES as readonly string[]).includes(n);
export const actionGroup = (n: InputName): ActionGroup => (isStick(n) ? 'sticks' : auxGroup(n as AuxName));
export const ACTION_GROUPS: { key: ActionGroup; names: InputName[] }[] = [
  { key: 'sticks', names: [...CONTROL_NAMES] },
  ...AUX_GROUP_NAMES.map((key) => ({ key, names: [...AUX_GROUPS[key]] as InputName[] })),
];
export const actionGroupName = (g: ActionGroup) => (g === 'sticks' ? t.controllerDb.ux.sticksGroup : t.setupScreen.groups[g]);
export const actionName = (n: InputName) => (isStick(n) ? t.controls[n as 'roll'] : t.auxControls[n as AuxName]);
