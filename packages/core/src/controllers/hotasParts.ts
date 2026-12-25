// Which physical part of a Thrustmaster T.Flight HOTAS One each of its inputs is (the X button on
// the throttle, the twist of the stick...), whatever it was named: "Button 5 (X)" and "Button X (5)"
// are one part. For drawing it (hotasSvg.ts) in the controller manager and the game's setup.
import { inputsOf, type BrowserMapping, type ControllerDb } from './db.ts';
import { resolvedChannels } from './layouts.ts';

/** Its buttons in the order of their numbers on Windows (the manual's B1..B5, F1, F2, X/A/B/Y). */
const BUTTON_PARTS = ['trigger', 'f2', 'b1', 'b2', 'x', 'a', 'b', 'y', 'b3', 'b4', 'view', 'menu', 'prev', 'next', 'b5'] as const;
const AXIS_PARTS = ['roll', 'pitch', 'twist', 'throttle', 'rocker', 'hat'] as const;
export type HotasPart = typeof AXIS_PARTS[number] | typeof BUTTON_PARTS[number] | 'guide';

const NAMES: [RegExp, HotasPart][] = [
  [/twist/, 'twist'], [/throttle/, 'throttle'], [/rocker|rudder/, 'rocker'], [/\bhat\b|\bpov\b/, 'hat'],
  [/stick[ -]?(\((left\/right|x)\)|x\b)|\broll\b/, 'roll'], [/stick[ -]?(\((forward\/back|up\/down|y)\)|y\b)|\bpitch\b/, 'pitch'],
  [/^view\b|view[ -]button/, 'view'], [/^menu\b|menu[ -]button/, 'menu'], [/guide|xbox|home/, 'guide'],
];

/** The part a name says: its words, else its button number ("Button X (5)", "Button 1 (trigger)", "b10"). */
function partNamed(name: string): HotasPart | undefined {
  const s = name.trim().toLowerCase();
  const named = NAMES.find(([re]) => re.test(s))?.[1];
  if (named) return named;
  const n = /\((\d+)\)/.exec(s)?.[1] ?? /^(?:button[ -]?|b)(\d+)\b/.exec(s)?.[1] ?? /-(\d+)$/.exec(s)?.[1];
  return n ? BUTTON_PARTS[Number(n) - 1] : undefined;
}

/** Whether a model is the T.Flight HOTAS One, drawn as one (hotasSvg.ts). */
export function isHotasOne(db: ControllerDb, modelId: string): boolean {
  const m = db.models.find((x) => x.id === modelId);
  return !!m && /t\.?[ -]?flight[ -]hotas[ -]one/i.test(`${m.id} ${m.name}`);
}

/** The part each input of a HOTAS One is, by input id: from its label, else its id. An input
 *  that is none is left out. Empty for any other model. */
export function hotasParts(db: ControllerDb, modelId: string): Map<string, HotasPart> {
  const out = new Map<string, HotasPart>();
  if (!isHotasOne(db, modelId)) return out;
  for (const i of inputsOf(db, modelId)) {
    const part = partNamed(i.label) ?? partNamed(i.id.slice(i.id.lastIndexOf('/') + 1));
    if (part) out.set(i.id, part);
  }
  return out;
}

/** The part on a raw channel, and whether that channel counts the other way round (on Windows the
 *  throttle reads -1 pushed forward), as in ChannelFact.sign. */
export interface HotasChannel { part: HotasPart; sign: 1 | -1 }

/** The part on each raw channel of a connected HOTAS One, as its browser mapping in the database
 *  says (with what it takes from the mapping for any browser). */
export function hotasPartsByChannel(known: { db: ControllerDb; modelId: string; mapping: BrowserMapping }): Map<number, HotasChannel> {
  const parts = hotasParts(known.db, known.modelId);
  return new Map(resolvedChannels(known.db, known.mapping).flatMap((c) => {
    const part = parts.get(c.input);
    return part ? [[c.channel, { part, sign: c.sign ?? 1 }] as const] : [];
  }));
}
