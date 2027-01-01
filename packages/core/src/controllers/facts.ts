// What free lists say of a controller nobody has tested with the game, by its key ("054c:09cc"). Written by
// scripts/import-controller-facts.ts; the lists' licences are beside the data. Nothing imports this yet: a screen or the
// controller manager may (docs/CONTROLLER_DB.md, "Facts from free lists"), and then carries the tables, 130 KB.
import facts from '../data/controllers/facts.json' with { type: 'json' };
import makers from '../data/controllers/usb-makers.json' with { type: 'json' };
import { PAD_SYSTEMS, type ControllerFacts, type PadSystem, type PadType, type UsbMakers, type XInputKind } from './factsDb.ts';

const FACTS = facts as ControllerFacts, MAKERS = makers as UsbMakers;

/** What is printed on the four buttons at the right thumb, if its type says: A at the bottom (Xbox), B there (Nintendo), or shapes. */
export type FaceLabels = 'xbox' | 'nintendo' | 'playstation';
const LABELS: Partial<Record<PadType, FaceLabels>> = {
  xbox360: 'xbox', xboxOne: 'xbox', xboxElite: 'xbox', steam: 'xbox', steam2: 'xbox', steamDeck: 'xbox', horiSteam: 'xbox',
  ps3: 'playstation', ps4: 'playstation', ps4XInput: 'playstation', ps5: 'playstation', ps5Edge: 'playstation',
  switchPro: 'nintendo', switchLike: 'nintendo', switchXInput: 'nintendo', joyConLeft: 'nintendo', joyConRight: 'nintendo', joyConPair: 'nintendo', switch2Pro: 'nintendo', switch2Like: 'nintendo',
};

/** Each missing where the lists do not say. */
export interface PadFacts {
  /** SDL's type, and the labels that come with it: as its maker sells it, and a few print their own. */
  type?: PadType;
  labels?: FaceLabels;
  /** Chrome and Edge give it the standard layout themselves on these systems; Firefox does, on any. */
  chrome?: PadSystem[];
  firefox?: true;
  /** It talks XInput: on Windows it then comes with the standard layout in any browser. */
  xinput?: XInputKind;
  maker?: string;
}

let types: Map<string, PadType> | undefined, xinput: Map<string, XInputKind> | undefined;
const byId = <T extends string>(lists: Partial<Record<T, string[]>>) =>
  new Map((Object.entries(lists) as [T, string[]][]).flatMap(([what, ids]) => ids.map((id) => [id, what] as const)));

/** What the lists say of a controller's key; undefined: nothing, or the key has no ids. */
export function padFacts(key: string): PadFacts | undefined {
  if (!/^[0-9a-f]{4}:[0-9a-f]{4}$/.test(key)) return undefined;
  types ??= byId(FACTS.types);
  xinput ??= byId(FACTS.xinput);
  const type = types.get(key), on = FACTS.chromium[key], kind = xinput.get(key), maker = MAKERS.makers[key.slice(0, 4)];
  const found: PadFacts = {
    ...(type && { type }), ...(type && LABELS[type] && { labels: LABELS[type] }),
    ...(on && { chrome: PAD_SYSTEMS.filter((system) => on.includes(system[0])) }), ...(FACTS.firefox.includes(key) && { firefox: true as const }),
    ...(kind && { xinput: kind }), ...(maker && { maker }),
  };
  return Object.keys(found).length ? found : undefined;
}

/** Where each comes from. */
export const FACT_SOURCES = { ...FACTS.sources, usb: MAKERS.source };
