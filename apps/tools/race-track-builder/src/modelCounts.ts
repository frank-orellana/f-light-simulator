// How heavy a model is to draw, counted once each: the catalogue shows and sorts all of them.
import type { Detail } from '@f-light/core/levels';
import { trianglesOf } from '@f-light/core/model/mesh';
import { filesOf, type Model } from '@f-light/core/model/model';
import { piecesHere } from './modelPieces';

const counted = new WeakMap<Model, Partial<Record<Detail, number>>>();

/** A model's triangles in one detail. Until its outside pieces are here each counts as a box; Vue then asks again. */
export function countOf(model: Model, detail: Detail): number {
  const outside = filesOf(model).length > 0, pieces = outside ? piecesHere(model) : undefined;
  if (outside && !pieces) return trianglesOf(model, detail).get('')!;
  let counts = counted.get(model);
  if (!counts) counted.set(model, counts = {});
  return counts[detail] ??= trianglesOf(model, detail, pieces).get('')!;
}
