// Small shared bits of the manager's look.
import type { ControllerType } from '@f-light/core/profile';
import { AUX_GROUP_NAMES, AUX_GROUPS, auxGroup, type AuxGroup } from '@f-light/core/auxGroups';
import { CONTROL_NAMES, takesTwoButtons, type AuxName, type InputName } from '@f-light/core/input';
import type { InputAction, KnownInput, KnownLayout } from '@f-light/core/controllers/db';
import { actionWay, type GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { t } from './i18n';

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

/** An action as it is picked: its name, and on a button that moves it one way only, the way. */
export type PickedAction = Pick<InputAction, 'name' | 'way'>;
const isButton = (i: Pick<KnownInput, 'kind'>) => i.kind === 'button' || i.kind === 'trigger';
/** The way an input's action moves its control, or undefined when it moves it both ways (a stick,
 *  a hat) or has none (a switch; flaps a notch a press). */
export const wayOf = (i: Pick<KnownInput, 'kind'>, a: PickedAction, part?: GamepadPart): 1 | -1 | undefined =>
  (isButton(i) && takesTwoButtons(a.name) && (a.name !== 'flaps' || a.way) ? actionWay(a, part) : undefined);
const wayName = (n: InputName, way: 1 | -1) => t.controllerDb.ux.actionWays[n as keyof typeof t.controllerDb.ux.actionWays][way === 1 ? 1 : 0];
/** What an input does, in words: "Look left" on a button, "Look left and right" on a stick. */
export function actionText(i: Pick<KnownInput, 'kind'>, a: PickedAction, part?: GamepadPart): string {
  const way = wayOf(i, a, part);
  return way ? wayName(a.name, way) : actionName(a.name);
}
/** The actions an input can be given, by group: on a button, each way of a control on its own. */
export const actionOptions = (i: Pick<KnownInput, 'kind'>): { key: ActionGroup; options: { value: string; text: string }[] }[] =>
  ACTION_GROUPS.map(({ key, names }) => ({
    key,
    options: names.flatMap((n) => [
      ...(isButton(i) && takesTwoButtons(n) && n !== 'flaps' ? [] : [{ value: n as string, text: actionName(n) }]),
      ...(isButton(i) && takesTwoButtons(n) ? ([-1, 1] as const).map((way) => ({ value: `${n}:${way}`, text: wayName(n, way) })) : []),
    ]),
  }));
export const actionValue = (i: Pick<KnownInput, 'kind'>, a: PickedAction, part?: GamepadPart) => {
  const way = wayOf(i, a, part);
  return way ? `${a.name}:${way}` : a.name;
};
export function pickedAction(value: string): PickedAction {
  const [name, way] = value.split(':');
  return { name: name as InputName, ...(way && { way: way === '1' ? 1 as const : -1 as const }) };
}

/** Where a record comes from, a line each. */
export const sourceText = (f: { sources: { kind: string; title?: string; url?: string; note?: string; at: string }[] }) =>
  f.sources.map((s) => `${s.title ?? s.note ?? s.url ?? s.kind} (${s.at})`).join('\n');

/** A browser and system in words: "Firefox on Windows", "Chrome or Edge on Android", or any. */
export function systemText(m: { browser?: string; os?: string; platform?: string; version?: number }): string {
  const w = t.controllerDb.systems;
  const named = (list: Record<string, string>, k: string | undefined) => (k ? list[k] ?? k : '');
  const where = (w.platforms as Record<string, string>)[m.platform ?? ''] ?? named(w.browsers, m.browser);
  const os = named(w.oses, m.os);
  const name = where && m.version ? `${where} ${m.version}` : where;
  return name && os ? w.on(name, os) : name || os || t.controllerDb.anySystem;
}
/** The browser and system a layout is for. */
export const layoutSystem = (l: KnownLayout) => systemText(l.match);

/** A layout in words: its connection, browser and system, counts and status. */
export function layoutLabel(l: KnownLayout, c: { kind: keyof typeof t.controllerDb.connectionKinds; via?: string }) {
  const tr = t.controllerDb, m = l.match;
  const counts = m.axes === undefined && m.buttons === undefined ? tr.anyCounts : tr.countsShort(m.axes ?? 0, m.buttons ?? 0);
  const conn = tr.connectionKinds[c.kind] + (c.via ? ` (${c.via})` : '');
  return tr.layoutOption(conn, layoutSystem(l), counts, tr.status[l.status]);
}
