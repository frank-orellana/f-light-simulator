// The models of the airliners parked at airports' gates (worldAeroways.ts, WorldGate.stand), and which
// gates have one. Apart from the catalogue (models.ts), which the game does not carry.
import narrow from '../data/models/airliner.json' with { type: 'json' };
import regional from '../data/models/airlinerRegional.json' with { type: 'json' };
import wide from '../data/models/airlinerWide.json' with { type: 'json' };
import type { Structure } from '../map.ts';
import { boxStructure, modelKind, objectBoxesOf } from '../props.ts';
import type { StandSize, WorldGate } from '../worldAeroways.ts';
import { parseModel, type Model } from './model.ts';

const files: Record<StandSize, unknown> = { regional, narrow, wide };
const read = new Map<StandSize, Model>();

export function airlinerModel(size: StandSize): Model {
  let model = read.get(size);
  if (!model) read.set(size, model = parseModel(files[size]));
  return model;
}

/** One standing at x, y, z with its nose to `heading`. */
export interface ParkedAirliner { x: number; y: number; z: number; heading: number; size: StandSize }

/** Its boxes to fly into. */
export const airlinerSolids = ({ x, y, z, heading, size }: ParkedAirliner): Structure[] =>
  objectBoxesOf({ id: size, kind: size, position: [x, y, z], heading }, modelKind(airlinerModel(size))!).map(boxStructure);

/** Of every four stands, about this many are taken. */
const TAKEN = 3;
/** Whether an airliner is parked at the gate: always the same ones, told by where they are. */
export const isTaken = ({ stand }: WorldGate) =>
  !!stand && (Math.imul(Math.round(stand.u * 16384) * 31 + Math.round(stand.v * 16384), 2654435761) >>> 16) % 4 < TAKEN;
