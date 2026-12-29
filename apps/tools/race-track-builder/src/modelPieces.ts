// What the outside pieces of the models look like, read once for each model that has any: the
// catalogue's pictures and the triangle counts need them.
import { shallowReactive, toRaw } from 'vue';
import type { Pieces } from '@f-light/core/model/mesh';
import { filesOf, type Model } from '@f-light/core/model/model';
import { loadPieces } from './modelsServer';

const asked = new WeakMap<Model, Promise<Pieces | undefined>>();
const here = shallowReactive(new WeakMap<Model, Pieces>());

/** A model's outside pieces; none if it has none, or if they cannot be read: it then shows as boxes. */
export function piecesOf(of: Model): Promise<Pieces | undefined> {
  const model = toRaw(of);
  let pieces = asked.get(model);
  if (!pieces) {
    const files = filesOf(model);
    pieces = !files.length ? Promise.resolve(undefined) : Promise.all(files.map(loadPieces)).then((got) => {
      const all: Pieces = new Map(got.flatMap((one) => [...one]));
      here.set(model, all);
      return all;
    }).catch((e: unknown) => { console.error(e); return undefined; });
    asked.set(model, pieces);
  }
  return pieces;
}

/** Those of them that are here, asking for them if not: what shows them is drawn again once they come. */
export function piecesHere(of: Model): Pieces | undefined {
  const pieces = here.get(toRaw(of));
  if (!pieces) piecesOf(of).catch(console.error);
  return pieces;
}
