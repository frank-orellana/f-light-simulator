// Which physical part of a gamepad each of its inputs is (the A button, the left trigger...),
// whatever it was named: "Button 6", "RB" and "Right bumper" are one part. For telling that two
// inputs are the same one (merge.ts) and for drawing it (the controller manager).
import { inputsOf, type BrowserMapping, type ControllerDb, type InputAction, type KnownInput } from './db.ts';
import { resolvedChannels } from './layouts.ts';

const STICK_PARTS = ['left-x', 'left-y', 'right-x', 'right-y'] as const;
/** In the order of the browsers' standard gamepad. Named as on an Xbox controller, by place: a is
 *  the lowest face button, whatever letter is printed on it. */
const BUTTON_PARTS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'view', 'menu', 'ls', 'rs', 'up', 'down', 'left', 'right', 'guide'] as const;
export type GamepadPart = typeof STICK_PARTS[number] | typeof BUTTON_PARTS[number];

const NAMES: [RegExp, GamepadPart][] = [
  [/^left stick \((left\/right|x)\)$|^left stick x$/, 'left-x'], [/^left stick \((up\/down|y)\)$|^left stick y$/, 'left-y'],
  [/^right stick \((left\/right|x)\)$|^right stick x$/, 'right-x'], [/^right stick \((up\/down|y)\)$|^right stick y$/, 'right-y'],
  [/^a$/, 'a'], [/^b$/, 'b'], [/^x$/, 'x'], [/^y$/, 'y'],
  [/^(lb|l1?|left (bumper|shoulder))$/, 'lb'], [/^(rb|r1?|right (bumper|shoulder))$/, 'rb'],
  [/^(lt|zl|l2|left trigger)$/, 'lt'], [/^(rt|zr|r2|right trigger)$/, 'rt'],
  [/^(view|back|select|minus)$/, 'view'], [/^(menu|start|options|plus)$/, 'menu'],
  [/^(ls|l3|left stick \(?(press|click)\)?)$/, 'ls'], [/^(rs|r3|right stick \(?(press|click)\)?)$/, 'rs'],
  [/^d-?pad[ -]up$/, 'up'], [/^d-?pad[ -]down$/, 'down'], [/^d-?pad[ -]left$/, 'left'], [/^d-?pad[ -]right$/, 'right'],
  [/^(guide|home|xbox)$/, 'guide'],
];

/** The part a name says: its own words, or its number in the standard gamepad ("Axis 1", "Button 6"). */
function partNamed(name: string): GamepadPart | undefined {
  const s = name.trim().toLowerCase();
  const axis = /^axis[ -](\d+)$/.exec(s);
  if (axis) return STICK_PARTS[Number(axis[1]) - 1];
  const button = /^button[ -](\d+)$/.exec(s);
  if (button) return BUTTON_PARTS[Number(button[1]) - 1];
  const bare = s.replace(/^button[ -]/, '');
  return NAMES.find(([re]) => re.test(bare))?.[1];
}

/**
 * The part each input of a gamepad is, by input id: from its channel where a browser reads the
 * controller as a standard gamepad, else from its label or id. An input that is none is left
 * out; two inputs may be the same part. Empty for other types of controller.
 */
export function gamepadParts(db: ControllerDb, modelId: string): Map<string, GamepadPart> {
  const out = new Map<string, GamepadPart>();
  if (db.models.find((m) => m.id === modelId)?.type !== 'gamepad') return out;
  const layouts = new Set(db.layouts.filter((l) => l.modelId === modelId).map((l) => l.id));
  for (const m of db.mappings) {
    if (!layouts.has(m.layoutId) || !m.when.standard || m.when.axes !== STICK_PARTS.length) continue;
    for (const c of m.channels) {
      const part = STICK_PARTS[c.channel] ?? BUTTON_PARTS[c.channel - STICK_PARTS.length];
      if (part && !out.has(c.input)) out.set(c.input, part);
    }
  }
  const named = (i: KnownInput) => partNamed(i.label) ?? partNamed(i.id.slice(i.id.lastIndexOf('/') + 1));
  for (const i of inputsOf(db, modelId)) {
    const part = out.get(i.id) ?? named(i);
    if (part) out.set(i.id, part);
  }
  return out;
}

/** The part on each raw channel of a connected gamepad (its axes, then its buttons): the browser's
 *  standard order, else what its mapping in the database says. */
export function partsByChannel(
  pad: { standard: boolean; axes: number }, known?: { db: ControllerDb; modelId: string; mapping: BrowserMapping } | null,
): Map<number, GamepadPart> {
  if (pad.standard && pad.axes === STICK_PARTS.length) return new Map([...STICK_PARTS, ...BUTTON_PARTS].map((p, i) => [i, p]));
  const parts = known ? gamepadParts(known.db, known.modelId) : null;
  return new Map((known ? resolvedChannels(known.db, known.mapping) : []).flatMap((c) => {
    const part = parts?.get(c.input);
    return part ? [[c.channel, part] as const] : [];
  }));
}

const LEFT: readonly (GamepadPart | undefined)[] = ['left', 'lb', 'lt'];
/** The way a button moves a control that takes two (input.ts takesTwoButtons): what its action
 *  says, else what its place on the gamepad does: left is left, and down is down, but pulls back
 *  for pitch and trim. */
export function actionWay(action: Pick<InputAction, 'name' | 'way'>, part: GamepadPart | undefined): 1 | -1 {
  if (action.way) return action.way;
  if (action.name === 'pitch' || action.name === 'trim') return part === 'up' ? -1 : 1;
  return LEFT.includes(part) || part === 'down' ? -1 : 1;
}

/** Concise physical maker label for each Xbox-style gamepad part. */
export function gamepadPartLabel(part: GamepadPart): string {
  return GAMEPAD_PART_LABELS[part];
}

const GAMEPAD_PART_LABELS: Record<GamepadPart, string> = {
  'left-x': 'Left stick (left/right)',
  'left-y': 'Left stick (up/down)',
  'right-x': 'Right stick (left/right)',
  'right-y': 'Right stick (up/down)',
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  lb: 'LB',
  rb: 'RB',
  lt: 'LT',
  rt: 'RT',
  view: 'View',
  menu: 'Menu',
  ls: 'LS',
  rs: 'RS',
  up: 'D-pad up',
  down: 'D-pad down',
  left: 'D-pad left',
  right: 'D-pad right',
  guide: 'Guide',
};

/** Whether a gamepad is laid out as an Xbox controller, by its name: "Xbox One Game Controller",
 *  "Xbox-style controller", XInput. */
export function isXboxStyle(db: ControllerDb, modelId: string): boolean {
  const m = db.models.find((x) => x.id === modelId);
  return m?.type === 'gamepad' && /xbox|xinput/i.test(`${m.id} ${m.name}`);
}
