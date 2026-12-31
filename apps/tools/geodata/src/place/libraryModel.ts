// A model of the library (packages/core/src/data/models, made in the model editor) as a building of the
// city's tiles: where it stands is the place's to say (washingtonLandmarks.ts), what it looks like is the model's.
import { readFileSync } from 'node:fs';
import type { CityPart } from './cityTiles.ts';
import { withoutHidden } from './hidden.ts';
import { type Facade, type GeoPoint, type Model, modelMeshes, parseModel } from './simCore.ts';
import type { Solid } from './solid.ts';

type Colour = [number, number, number];

export interface Standing {
  /** What its heights are counted from: the lowest ground there is to it, as the game takes only what is just below a building's own ground down to its foundation. */
  place: GeoPoint;
  /** Where the model's middle is, m east and north of there; its height 0 is on the ground there. */
  at?: readonly [east: number, north: number];
  /** Where its front (z) looks, radians clockwise from north. */
  heading?: number;
  /** The same each time: the first of its parts' numbers. */
  lot: number;
  /** How far down its walls go, m, on a slope. */
  foot?: number;
  /** Walls and roofs of another colour than the model's, by material. */
  walls?: Readonly<Record<string, Colour>>;
  roofs?: Readonly<Record<string, Colour>>;
  /** Walls with windows, or that mirror the sky, by material; else plain. */
  facades?: Readonly<Record<string, Facade>>;
  /** Where the open map has buildings that are none, as the stairs up to it: corners round it, m, in the model's axes. */
  clears?: readonly (readonly [x: number, z: number])[];
}

interface Block extends Solid { low: number[]; high: number[] }

/** Blocks no further into each other than this only touch, m. */
const TOUCH = 0.02;

/** What a material lacks far away: its shape there is none, not one made from what is near. */
const NONE: Solid = { points: [], triangles: [] };

/** The model's parts: one for each material that it has near by or far away, or more where its blocks go into each other. */
export function modelParts(model: Model, { place, at: [east, north] = [0, 0], heading = 0, lot, foot = 5, walls = {}, roofs = {}, facades = {}, clears }: Standing): CityPart[] {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const turned = (x: number, z: number): [number, number] => [x * cos + z * sin + east, z * cos - x * sin + north];
  const placed = ({ points, triangles }: Solid): Solid => ({ points: points.map(([x, y, z]) => { const [e, n] = turned(x, z); return [e, y, n]; }), triangles });
  const near = withoutHidden(new Map([...solidsOf(model, 'high')].flatMap(([material, solids]) => layers(solids).map((s, i) => [`${material} ${i}`, s] as const)))), far = new Map([...solidsOf(model, 'low')].map(([material, solids]) => [material, together(solids)]));
  const parts = Object.keys(model.materials).flatMap((material) => {
    const own = [...near].filter(([of, { triangles }]) => triangles.length && of.startsWith(`${material} `)).map(([, solid]) => solid);
    return (own.length || !far.has(material) ? own : [NONE]).map((solid, i) => ({ material, solid, far: i ? NONE : far.get(material) ?? NONE }));
  });
  return parts.map(({ material, solid, far }, i) => {
    const own = colourOf(model.materials[material].colour), look = { facade: facades[material] ?? 'plain', wall: walls[material] ?? own, roof: roofs[material] ?? own };
    return {
      solid: placed(solid), far: placed(far), centre: place, lot: lot + i, whole: true, foot,
      look: () => look, ...(i ? {} : { clears: clears?.map(([x, z]) => turned(x, z)) }),
    };
  });
}

/**
 * The blocks of some solids, those that start inside or on another one apart from it: the game takes a point for solid where the first face of
 * a building over it is a top (core citySolids.ts), and under a beam that a wall goes up into, that is the beam's underside.
 */
function layers(solids: readonly Solid[]): Solid[] {
  const blocks: Block[] = [];
  for (const { points, triangles } of solids) {
    const up = new Map<string, string>(), key = (i: number) => points[i].map((v) => Math.round(v * 1e3)).join();
    const root = (k: string): string => { let at = k; while ((up.get(at) ?? at) !== at) at = up.get(at)!; up.set(k, at); return at; };
    for (const [a, b, c] of triangles) for (const i of [b, c]) up.set(root(key(i)), root(key(a)));
    const own = new Map<string, Block>();
    for (const t of triangles) {
      const k = root(key(t[0]));
      let block = own.get(k);
      if (!block) own.set(k, block = { points, triangles: [], low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] });
      block.triangles.push(t);
      for (const i of t) for (let a = 0; a < 3; a++) { block.low[a] = Math.min(block.low[a], points[i][a]); block.high[a] = Math.max(block.high[a], points[i][a]); }
    }
    blocks.push(...own.values());
  }
  const startsIn = (a: Block, b: Block) => a.low[1] > b.low[1] + TOUCH && a.low[1] < b.high[1] + TOUCH;
  const meet = (a: Block, b: Block) => [0, 2].every((k) => a.low[k] < b.high[k] - TOUCH && b.low[k] < a.high[k] - TOUCH) && (startsIn(a, b) || startsIn(b, a));
  const out: Block[][] = [];
  for (const block of blocks.sort((a, b) => a.low[1] - b.low[1])) {
    const layer = out.find((l) => !l.some((other) => meet(block, other)));
    if (layer) layer.push(block); else out.push([block]);
  }
  return out.map(together);
}

/** Several solids as one. */
function together(solids: readonly Solid[]): Solid {
  const out: Solid = { points: [], triangles: [] };
  for (const { points, triangles } of solids) {
    const at = new Map<number, number>();
    const own = (i: number) => { let k = at.get(i); if (k === undefined) { at.set(i, k = out.points.length); out.points.push(points[i]); } return k; };
    for (const [a, b, c] of triangles) out.triangles.push([own(a), own(b), own(c)]);
  }
  return out;
}

const LIBRARY = new URL('../../../../../packages/core/src/data/models/', import.meta.url);
/** A model of the library, by its name. */
export const libraryModel = (id: string): Model => parseModel(JSON.parse(readFileSync(new URL(`${id}.json`, LIBRARY), 'utf8')));

const colourOf = (hex: string): Colour => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as Colour;

/** What is of each material, the model's pieces one by one, their triangles wound as a city's are: the other way round. */
function solidsOf(model: Model, detail: 'high' | 'low'): Map<string, Solid[]> {
  const out = new Map<string, Solid[]>();
  for (const { material, positions, indices } of modelMeshes(model, detail)) {
    const solid: Solid = { points: [], triangles: [] }, list = out.get(material);
    if (list) list.push(solid); else out.set(material, [solid]);
    for (let i = 0; i < positions.length; i += 3) solid.points.push([positions[i], positions[i + 1], positions[i + 2]]);
    for (let i = 0; i < indices.length; i += 3) solid.triangles.push([indices[i], indices[i + 2], indices[i + 1]]);
  }
  return out;
}
