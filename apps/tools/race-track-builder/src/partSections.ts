// The model editor's list of parts, by whether the 3D view draws them: the drawn ones, those of other levels of detail, those nobody sees.
import type { Detail } from '@f-light/core/levels';
import { isIn, type ModelPart } from '@f-light/core/model/model';

export type PartState = 'drawn' | 'other' | 'never';

/** Of every part, by its path ('group/part'), in a level the model has. A group is what any part in it is: drawn before other before never. */
export function partStates(parts: readonly ModelPart[], detail: Detail): Map<string, PartState> {
  const out = new Map<string, PartState>();
  const walk = (list: readonly ModelPart[], group: string, inOther: boolean, groupSeen: ModelPart['seen']): PartState[] => list.map((part) => {
    const path = group + part.id, other = inOther || !isIn(part, detail), seen = part.seen ?? groupSeen;
    out.set(path, 'drawn'); // its place, before what is in it
    const own: PartState = seen === 'never' ? 'never' : other ? 'other' : 'drawn';
    const inside = part.shape === 'group' ? walk(part.parts, `${path}/`, other, seen) : [];
    const state = inside.length ? (['drawn', 'other', 'never'] as const).find((s) => inside.includes(s))! : own;
    out.set(path, state);
    return state;
  });
  walk(parts, '', false, undefined);
  return out;
}
