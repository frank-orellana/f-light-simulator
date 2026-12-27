// Which physical part of a Nintendo Switch Pro Controller each of its inputs is, whatever it was
// named. Uses Nintendo's physical face-button letters (A right, B down, X top, Y left), not
// Xbox's. For drawing it (switchProSvg.ts) in the controller manager and the game's setup.
import type { ControllerInfo } from '../controllerInfo.ts';
import { inputsOf, type BrowserMapping, type ControllerDb, type KnownInput } from './db.ts';
import { resolvedChannels } from './layouts.ts';

export type SwitchProPart =
  | 'left-x' | 'left-y' | 'right-x' | 'right-y'
  | 'b' | 'a' | 'y' | 'x'
  | 'l' | 'r' | 'zl' | 'zr'
  | 'minus' | 'plus' | 'ls' | 'rs'
  | 'up' | 'down' | 'left' | 'right'
  | 'home' | 'capture';

/** W3C standard gamepad order for a Nintendo Switch Pro Controller (physical Nintendo letters). */
const STANDARD_PARTS: readonly SwitchProPart[] = [
  'left-x', 'left-y', 'right-x', 'right-y',
  'b', 'a', 'y', 'x',
  'l', 'r', 'zl', 'zr',
  'minus', 'plus', 'ls', 'rs',
  'up', 'down', 'left', 'right',
  'home', 'capture',
];

const PART_LABELS: Record<SwitchProPart, string> = {
  'left-x': 'Left stick (left/right)',
  'left-y': 'Left stick (up/down)',
  'right-x': 'Right stick (left/right)',
  'right-y': 'Right stick (up/down)',
  b: 'B',
  a: 'A',
  y: 'Y',
  x: 'X',
  l: 'L',
  r: 'R',
  zl: 'ZL',
  zr: 'ZR',
  minus: '−',
  plus: '+',
  ls: 'LS',
  rs: 'RS',
  up: 'D-pad up',
  down: 'D-pad down',
  left: 'D-pad left',
  right: 'D-pad right',
  home: 'HOME',
  capture: 'Capture',
};

/** Whether text (model id, name, layout name, or Gamepad.id) describes a Nintendo Switch Pro
 *  Controller. Never matches Joy-Cons (057e:2006/2007/2008/200e) or Xbox controllers. */
export function isSwitchProText(text: string): boolean {
  if (/057e:200[678e]|joy-?con|xbox|xinput/i.test(text)) return false;
  return /057e:2009/i.test(text) || /switch\s*pro|nintendo.*pro\s*controller|pro\s*controller.*057e/i.test(text);
}

/** Whether a database model is the Nintendo Switch Pro Controller. */
export function isSwitchPro(db: ControllerDb, modelId: string): boolean {
  const m = db.models.find((x) => x.id === modelId);
  if (!m || m.type !== 'gamepad') return false;
  const names = db.layouts.filter((l) => l.modelId === modelId).flatMap((l) => l.names);
  return isSwitchProText(`${m.id} ${m.name} ${names.join(' ')}`);
}

/** Whether a live Gamepad is a Nintendo Switch Pro Controller, by vendor:product id or id string. */
export function isSwitchProPad(pad: { id: string; info: Pick<ControllerInfo, 'vendorId' | 'productId'> }): boolean {
  if (pad.info.vendorId === '057e' && pad.info.productId === '2009') return true;
  return isSwitchProText(pad.id);
}

const NAMES: [RegExp, SwitchProPart][] = [
  [/^left stick \((left\/right|x)\)$|^left[- ]?stick[- ]?x$|^left-x$/, 'left-x'],
  [/^left stick \((up\/down|y)\)$|^left[- ]?stick[- ]?y$|^left-y$/, 'left-y'],
  [/^right stick \((left\/right|x)\)$|^right[- ]?stick[- ]?x$|^right-x$/, 'right-x'],
  [/^right stick \((up\/down|y)\)$|^right[- ]?stick[- ]?y$|^right-y$/, 'right-y'],
  [/^(ls|l3|left stick \(?(press|click)\)?)$/, 'ls'],
  [/^(rs|r3|right stick \(?(press|click)\)?)$/, 'rs'],
  [/^(?:d-?pad[ -])?up(?:\s+button)?$/, 'up'],
  [/^(?:d-?pad[ -])?down(?:\s+button)?$/, 'down'],
  [/^(?:d-?pad[ -])?left(?:\s+button)?$/, 'left'],
  [/^(?:d-?pad[ -])?right(?:\s+button)?$/, 'right'],
  [/^a(?:\s+button)?$/, 'a'],
  [/^b(?:\s+button)?$/, 'b'],
  [/^x(?:\s+button)?$/, 'x'],
  [/^y(?:\s+button)?$/, 'y'],
  [/^(?:l|l1|left (?:bumper|shoulder))(?:\s+button)?$/, 'l'],
  [/^(?:r|r1|right (?:bumper|shoulder))(?:\s+button)?$/, 'r'],
  [/^(?:zl|l2|left trigger)(?:\s+trigger|\s+button)?$/, 'zl'],
  [/^(?:zr|r2|right trigger)(?:\s+trigger|\s+button)?$/, 'zr'],
  [/^(?:[−-]\s*\(minus\)|minus|−|-|view|back|select)(?:\s+button)?$/, 'minus'],
  [/^(?:\+\s*\(plus\)|plus|\+|menu|start|options)(?:\s+button)?$/, 'plus'],
  [/^capture(?:\s+button)?$/, 'capture'],
  [/^(?:home|guide)(?:\s+button)?$/, 'home'],
];

function partNamed(name: string): SwitchProPart | undefined {
  const s = name.trim().toLowerCase();
  const bare = s.replace(/^button[ -]/, '');
  return NAMES.find(([re]) => re.test(s))?.[1] ?? NAMES.find(([re]) => re.test(bare))?.[1];
}

/** The part each input of a Switch Pro Controller is, by input id: label/id first, then falling
 *  back to a standard 4-axis mapping's channel order for any still-unmatched inputs. */
export function switchProParts(db: ControllerDb, modelId: string): Map<string, SwitchProPart> {
  const out = new Map<string, SwitchProPart>();
  if (!isSwitchPro(db, modelId)) return out;
  const named = (i: KnownInput) => partNamed(i.label) ?? partNamed(i.id.slice(i.id.lastIndexOf('/') + 1));
  for (const i of inputsOf(db, modelId)) {
    const part = named(i);
    if (part) out.set(i.id, part);
  }
  const layouts = new Set(db.layouts.filter((l) => l.modelId === modelId).map((l) => l.id));
  for (const m of db.mappings) {
    if (!layouts.has(m.layoutId) || !m.when.standard || m.when.axes !== 4) continue;
    for (const c of m.channels) {
      const part = STANDARD_PARTS[c.channel];
      if (part && !out.has(c.input)) out.set(c.input, part);
    }
  }
  return out;
}

/** The part on each raw channel of a connected Switch Pro Controller: from its database mapping
 *  when known, or the W3C standard 4-axis order otherwise. */
export function switchProPartsByChannel(
  pad: { standard: boolean; axes: number },
  known?: { db: ControllerDb; modelId: string; mapping: BrowserMapping } | null,
): Map<number, SwitchProPart> {
  if (known) {
    const parts = switchProParts(known.db, known.modelId);
    return new Map(resolvedChannels(known.db, known.mapping).flatMap((c) => {
      const part = parts.get(c.input);
      return part ? [[c.channel, part] as const] : [];
    }));
  }
  if (pad.standard && pad.axes === 4) {
    return new Map(STANDARD_PARTS.map((p, i) => [i, p]));
  }
  return new Map();
}

/** Concise physical maker label for each Switch Pro part (Nintendo lettering). */
export function switchProPartLabel(part: SwitchProPart): string {
  return PART_LABELS[part];
}
