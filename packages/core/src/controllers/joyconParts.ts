// Which physical part of a Nintendo Switch Joy-Con (left, right, or paired L/R) each of its
// inputs is, whatever it was named. Uses Nintendo's physical face-button letters (A right, B down,
// X top, Y left), not Xbox's. For drawing it (joyconSvg.ts) in the controller manager and the
// game's controller setup.
import type { ControllerInfo } from '../controllerInfo.ts';
import { inputsOf, type BrowserMapping, type ControllerDb, type KnownInput } from './db.ts';
import { resolvedChannels } from './layouts.ts';

export type JoyConKind = 'left' | 'right' | 'pair';

export type JoyConPart =
  | 'left-x' | 'left-y' | 'ls'
  | 'right-x' | 'right-y' | 'rs'
  | 'up' | 'down' | 'left' | 'right'
  | 'a' | 'b' | 'x' | 'y'
  | 'l' | 'zl' | 'minus' | 'capture'
  | 'r' | 'zr' | 'plus' | 'home'
  | 'left-sl' | 'left-sr' | 'right-sl' | 'right-sr';

/** W3C standard gamepad order for a paired Joy-Con (L/R), with Nintendo's physical letters. */
const PAIR_STANDARD_PARTS: readonly JoyConPart[] = [
  'left-x', 'left-y', 'right-x', 'right-y',
  'b', 'a', 'y', 'x',
  'l', 'r', 'zl', 'zr',
  'minus', 'plus', 'ls', 'rs',
  'up', 'down', 'left', 'right',
  'home', 'capture',
];

/** Which Joy-Con arrangement a text (model id, name, layout name, or Gamepad.id) describes.
 *  Checks pair first because names like "Joy-Con (L/R)" and "Joy-Con (L and R together)" contain
 *  both L and R. Never matches the Switch Pro Controller (057e:2009). */
export function joyconKindFromText(text: string): JoyConKind | null {
  if (/057e:200[8e]/i.test(text) || /joy-?con.*(?:pair|l\s*[/+&]\s*r|l\s+and\s+r|together|dual|combined)/i.test(text)) {
    return 'pair';
  }
  if (/057e:2006/i.test(text) || /joy-?con.*(?:\(l\)|[-_\s]l\b|\bleft\b)/i.test(text)) return 'left';
  if (/057e:2007/i.test(text) || /joy-?con.*(?:\(r\)|[-_\s]r\b|\bright\b)/i.test(text)) return 'right';
  return null;
}

/** Which Joy-Con kind a database model is, or null for any other controller. */
export function joyconKind(db: ControllerDb, modelId: string): JoyConKind | null {
  const m = db.models.find((x) => x.id === modelId);
  if (!m || m.type !== 'gamepad') return null;
  const names = db.layouts.filter((l) => l.modelId === modelId).flatMap((l) => l.names);
  return joyconKindFromText(`${m.id} ${m.name} ${names.join(' ')}`);
}

/** Which Joy-Con kind a live Gamepad is, by USB/BT vendor:product id or its id string. */
export function joyconKindFromPad(pad: { id: string; info: Pick<ControllerInfo, 'vendorId' | 'productId'> }): JoyConKind | null {
  if (pad.info.vendorId === '057e') {
    if (pad.info.productId === '2006') return 'left';
    if (pad.info.productId === '2007') return 'right';
    if (pad.info.productId === '2008' || pad.info.productId === '200e') return 'pair';
  }
  return joyconKindFromText(pad.id);
}

const PAIR_NAMES: [RegExp, JoyConPart][] = [
  [/^left stick \((left\/right|x)\)$|^left[- ]?stick[- ]?x$|^left-x$/, 'left-x'],
  [/^left stick \((up\/down|y)\)$|^left[- ]?stick[- ]?y$|^left-y$/, 'left-y'],
  [/^(ls|l3|left stick \(?(press|click)\)?)$/, 'ls'],
  [/^right stick \((left\/right|x)\)$|^right[- ]?stick[- ]?x$|^right-x$/, 'right-x'],
  [/^right stick \((up\/down|y)\)$|^right[- ]?stick[- ]?y$|^right-y$/, 'right-y'],
  [/^(rs|r3|right stick \(?(press|click)\)?)$/, 'rs'],
  [/^left[- ]?sl$|^sl[- ]?\(l\)$/, 'left-sl'],
  [/^left[- ]?sr$|^sr[- ]?\(l\)$/, 'left-sr'],
  [/^right[- ]?sl$|^sl[- ]?\(r\)$/, 'right-sl'],
  [/^right[- ]?sr$|^sr[- ]?\(r\)$/, 'right-sr'],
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

/** The part a name says for the given Joy-Con kind; generic stick/rail names disambiguate by side. */
function partNamed(name: string, kind: JoyConKind): JoyConPart | undefined {
  const s = name.trim().toLowerCase();
  const bare = s.replace(/^button[ -]/, '');
  const single = (text: string): JoyConPart | undefined => {
    if (/^stick \((left\/right|x)\)$|^stick[- ]?x$/.test(text)) return kind === 'right' ? 'right-x' : 'left-x';
    if (/^stick \((up\/down|y)\)$|^stick[- ]?y$/.test(text)) return kind === 'right' ? 'right-y' : 'left-y';
    if (/^stick \(?(press|click)\)?$|^stick-press$/.test(text)) return kind === 'right' ? 'rs' : 'ls';
    if (/^sl(?:\s+button)?$/.test(text)) return kind === 'right' ? 'right-sl' : 'left-sl';
    if (/^sr(?:\s+button)?$/.test(text)) return kind === 'right' ? 'right-sr' : 'left-sr';
    return undefined;
  };
  return single(s) ?? single(bare)
    ?? PAIR_NAMES.find(([re]) => re.test(s))?.[1]
    ?? PAIR_NAMES.find(([re]) => re.test(bare))?.[1];
}

/** The part each input of a Joy-Con is, by input id: from its label, else its id. For a paired
 *  Joy-Con, still-unmatched inputs fall back to a standard 4-axis mapping's channel order. */
export function joyconParts(db: ControllerDb, modelId: string): Map<string, JoyConPart> {
  const out = new Map<string, JoyConPart>();
  const kind = joyconKind(db, modelId);
  if (!kind) return out;
  const named = (i: KnownInput) => partNamed(i.label, kind) ?? partNamed(i.id.slice(i.id.lastIndexOf('/') + 1), kind);
  for (const i of inputsOf(db, modelId)) {
    const part = named(i);
    if (part) out.set(i.id, part);
  }
  if (kind === 'pair') {
    const layouts = new Set(db.layouts.filter((l) => l.modelId === modelId).map((l) => l.id));
    for (const m of db.mappings) {
      if (!layouts.has(m.layoutId) || !m.when.standard || m.when.axes !== 4) continue;
      for (const c of m.channels) {
        const part = PAIR_STANDARD_PARTS[c.channel];
        if (part && !out.has(c.input)) out.set(c.input, part);
      }
    }
  }
  return out;
}

/** Concise physical maker label for each Joy-Con part (Nintendo lettering). */
export function joyconPartLabel(part: JoyConPart): string {
  return JOYCON_PART_LABELS[part];
}

const JOYCON_PART_LABELS: Record<JoyConPart, string> = {
  'left-x': 'Left stick (left/right)',
  'left-y': 'Left stick (up/down)',
  ls: 'LS',
  'right-x': 'Right stick (left/right)',
  'right-y': 'Right stick (up/down)',
  rs: 'RS',
  up: 'D-pad up',
  down: 'D-pad down',
  left: 'D-pad left',
  right: 'D-pad right',
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  l: 'L',
  zl: 'ZL',
  minus: '−',
  capture: 'Capture',
  r: 'R',
  zr: 'ZR',
  plus: '+',
  home: 'HOME',
  'left-sl': 'SL',
  'left-sr': 'SR',
  'right-sl': 'SL',
  'right-sr': 'SR',
};

/** The part on each raw channel of a connected Joy-Con: from its database mapping when known,
 *  or the W3C standard layout for a paired Joy-Con (4 axes). Single Joy-Con sideways mappings are
 *  never hard-coded. */
export function joyconPartsByChannel(
  pad: { standard: boolean; axes: number; kind?: JoyConKind | null },
  known?: { db: ControllerDb; modelId: string; mapping: BrowserMapping } | null,
): Map<number, JoyConPart> {
  if (known) {
    const parts = joyconParts(known.db, known.modelId);
    return new Map(resolvedChannels(known.db, known.mapping).flatMap((c) => {
      const part = parts.get(c.input);
      return part ? [[c.channel, part] as const] : [];
    }));
  }
  if (pad.kind === 'pair' && pad.standard && pad.axes === 4) {
    return new Map(PAIR_STANDARD_PARTS.map((p, i) => [i, p]));
  }
  return new Map();
}
