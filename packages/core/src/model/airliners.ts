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
export interface ParkedAirliner { x: number; y: number; z: number; heading: number; size: StandSize; /** Of its fin and winglets. */ paint: string }

/** Its boxes to fly into. */
export const airlinerSolids = ({ x, y, z, heading, size }: Omit<ParkedAirliner, 'paint'>): Structure[] =>
  objectBoxesOf({ id: size, kind: size, position: [x, y, z], heading }, modelKind(airlinerModel(size))!).map(boxStructure);

/** Of every four stands, about this many are taken. */
const TAKEN = 3;
/** Whether an airliner is parked at the gate: always the same ones, told by where they are. */
export const isTaken = ({ stand }: WorldGate) =>
  !!stand && numberOf(stand) % 4 < TAKEN;
const numberOf = ({ u, v }: { u: number; v: number }) => Math.imul(Math.round(u * 16384) * 31 + Math.round(v * 16384), 2654435761) >>> 16;

/** Made up, no airline's own. */
const PAINTS = ['#1f2f55', '#a3262c', '#1f6f78', '#2f6fb0', '#c8752a', '#3d7048', '#5a3a6e', '#4a5058'];
/** The colour of the airliner at a stand: always the same. */
export const paintOf = (stand: NonNullable<WorldGate['stand']>) => PAINTS[(numberOf(stand) >>> 2) % PAINTS.length];
/** The material of a model that is painted so. */
export function paintedMaterial(model: Model): string | undefined {
  const fin = model.parts.find((p) => p.id === 'fin');
  return fin && 'material' in fin && typeof fin.material === 'string' ? fin.material : undefined;
}
