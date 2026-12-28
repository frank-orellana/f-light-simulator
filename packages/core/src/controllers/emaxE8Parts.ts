// Which physical part of an Emax E8 transmitter each of its inputs is (gimbals, AUX1-AUX4
// switches), whatever it was named. For drawing it (emaxE8Svg.ts) in the controller manager and
// the game's setup.
import { inputsOf, type BrowserMapping, type ControllerDb } from './db.ts';
import { resolvedChannels } from './layouts.ts';

export type EmaxE8Part = 'left-x' | 'left-y' | 'right-x' | 'right-y' | 'aux1' | 'aux2' | 'aux3' | 'aux4';

/** The part on a raw channel, and whether that channel counts the other way round, as in ChannelFact.sign. */
export interface EmaxE8Channel { part: EmaxE8Part; sign: 1 | -1 }

const PART_LABELS: Record<EmaxE8Part, string> = {
  'left-x': 'Left stick (left/right)',
  'left-y': 'Left stick (up/down)',
  'right-x': 'Right stick (left/right)',
  'right-y': 'Right stick (up/down)',
  aux1: 'AUX1',
  aux2: 'AUX2',
  aux3: 'AUX3',
  aux4: 'AUX4',
};

const NAMES: [RegExp, EmaxE8Part][] = [
  [/^left stick \((left\/right|x)\)$|^left[- ]?stick[- ]?x$|^left-x$/, 'left-x'],
  [/^left stick \((up\/down|y)\)$|^left[- ]?stick[- ]?y$|^left-y$/, 'left-y'],
  [/^right stick \((left\/right|x)\)$|^right[- ]?stick[- ]?x$|^right-x$/, 'right-x'],
  [/^right stick \((up\/down|y)\)$|^right[- ]?stick[- ]?y$|^right-y$/, 'right-y'],
  [/\baux[ -]?1\b/, 'aux1'],
  [/\baux[ -]?2\b/, 'aux2'],
  [/\baux[ -]?3\b/, 'aux3'],
  [/\baux[ -]?4\b/, 'aux4'],
];

function partNamed(name: string): EmaxE8Part | undefined {
  const s = name.trim().toLowerCase();
  return NAMES.find(([re]) => re.test(s))?.[1];
}

/** Whether a model is the Emax E8 transmitter, drawn as one (emaxE8Svg.ts). */
export function isEmaxE8(db: ControllerDb, modelId: string): boolean {
  const m = db.models.find((x) => x.id === modelId);
  return !!m && m.type === 'radio' && /emax[ -]?e8/i.test(`${m.id} ${m.name}`);
}

/** The part each input of an Emax E8 is, by input id: from its label, else its id.
 *  Empty for any other model. */
export function emaxE8Parts(db: ControllerDb, modelId: string): Map<string, EmaxE8Part> {
  const out = new Map<string, EmaxE8Part>();
  if (!isEmaxE8(db, modelId)) return out;
  for (const i of inputsOf(db, modelId)) {
    const part = partNamed(i.label) ?? partNamed(i.id.slice(i.id.lastIndexOf('/') + 1));
    if (part) out.set(i.id, part);
  }
  return out;
}

/** The part on each raw channel of a connected Emax E8, as its browser mapping in
 *  the database says (with what it takes from the mapping for any browser). */
export function emaxE8PartsByChannel(known: { db: ControllerDb; modelId: string; mapping: BrowserMapping }): Map<number, EmaxE8Channel> {
  const parts = emaxE8Parts(known.db, known.modelId);
  return new Map(resolvedChannels(known.db, known.mapping).flatMap((c) => {
    const part = parts.get(c.input);
    return part ? [[c.channel, { part, sign: c.sign ?? 1 }] as const] : [];
  }));
}

/** Concise physical maker label for each Emax E8 part. */
export function emaxE8PartLabel(part: EmaxE8Part): string {
  return PART_LABELS[part];
}
