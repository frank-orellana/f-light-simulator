// How heavy a model is to draw, counted once each: the catalogue shows and sorts all of them.
import { trianglesOf, type Detail } from '@f-light/core/model/mesh';
import type { Model } from '@f-light/core/model/model';

const counted = new WeakMap<Model, Partial<Record<Detail, number>>>();

/** A model's triangles in one detail. */
export function countOf(model: Model, detail: Detail): number {
  let counts = counted.get(model);
  if (!counts) counted.set(model, counts = {});
  return counts[detail] ??= trianglesOf(model, detail).get('')!;
}
