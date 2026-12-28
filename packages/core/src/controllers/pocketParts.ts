// Which physical part of a RadioMaster Pocket each of its inputs is (gimbals, SA-SE switches,
// S1 pot), whatever it was named. For drawing it (pocketSvg.ts) in the controller manager and
// the game's setup.
import { inputsOf, type BrowserMapping, type ControllerDb } from './db.ts';
import { resolvedChannels } from './layouts.ts';

export type PocketPart = 'left-x' | 'left-y' | 'right-x' | 'right-y' | 'sa' | 'sb' | 'sc' | 'sd' | 'se' | 's1';

/** The part on a raw channel, and whether that channel counts the other way round, as in ChannelFact.sign. */
export interface PocketChannel { part: PocketPart; sign: 1 | -1 }

const PART_LABELS: Record<PocketPart, string> = {
  'left-x': 'Left stick (left/right)',
  'left-y': 'Left stick (up/down)',
  'right-x': 'Right stick (left/right)',
  'right-y': 'Right stick (up/down)',
  sa: 'SA',
  sb: 'SB',
  sc: 'SC',
  sd: 'SD',
  se: 'SE',
  s1: 'S1',
};

const NAMES: [RegExp, PocketPart][] = [
  [/^left stick \((left\/right|x)\)$|^left[- ]?stick[- ]?x$|^left-x$/, 'left-x'],
  [/^left stick \((up\/down|y)\)$|^left[- ]?stick[- ]?y$|^left-y$/, 'left-y'],
  [/^right stick \((left\/right|x)\)$|^right[- ]?stick[- ]?x$|^right-x$/, 'right-x'],
  [/^right stick \((up\/down|y)\)$|^right[- ]?stick[- ]?y$|^right-y$/, 'right-y'],
  [/\bsa\b/, 'sa'],
  [/\bsb\b/, 'sb'],
  [/\bsc\b/, 'sc'],
  [/\bsd\b/, 'sd'],
  [/\bse\b/, 'se'],
  [/\bs1\b/, 's1'],
];

function partNamed(name: string): PocketPart | undefined {
  const s = name.trim().toLowerCase();
  return NAMES.find(([re]) => re.test(s))?.[1];
}

/** Whether a model is the RadioMaster Pocket, drawn as one (pocketSvg.ts). */
export function isRadioMasterPocket(db: ControllerDb, modelId: string): boolean {
  const m = db.models.find((x) => x.id === modelId);
  return !!m && m.type === 'radio' && /radiomaster[ -]?pocket/i.test(`${m.id} ${m.name}`);
}

/** The part each input of a RadioMaster Pocket is, by input id: from its label, else its id.
 *  Empty for any other model. */
export function pocketParts(db: ControllerDb, modelId: string): Map<string, PocketPart> {
  const out = new Map<string, PocketPart>();
  if (!isRadioMasterPocket(db, modelId)) return out;
  for (const i of inputsOf(db, modelId)) {
    const part = partNamed(i.label) ?? partNamed(i.id.slice(i.id.lastIndexOf('/') + 1));
    if (part) out.set(i.id, part);
  }
  return out;
}

/** The part on each raw channel of a connected RadioMaster Pocket, as its browser mapping in
 *  the database says (with what it takes from the mapping for any browser). */
export function pocketPartsByChannel(known: { db: ControllerDb; modelId: string; mapping: BrowserMapping }): Map<number, PocketChannel> {
  const parts = pocketParts(known.db, known.modelId);
  return new Map(resolvedChannels(known.db, known.mapping).flatMap((c) => {
    const part = parts.get(c.input);
    return part ? [[c.channel, { part, sign: c.sign ?? 1 }] as const] : [];
  }));
}

/** Concise physical maker label for each RadioMaster Pocket part. */
export function pocketPartLabel(part: PocketPart): string {
  return PART_LABELS[part];
}
