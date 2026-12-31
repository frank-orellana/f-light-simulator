// The model files of what stands at an airfield, for the game to draw (apps/web render/field.ts and
// airfieldAids.ts). Apart from the catalogue, which the game does not carry, as radio.ts.
import hangarFile from '../data/models/hangar.json' with { type: 'json' };
import papiUnitFile from '../data/models/papiUnit.json' with { type: 'json' };
import windsockFile from '../data/models/windsock.json' with { type: 'json' };
import { parseModel, type Model } from './model.ts';

const FILES = { hangar: hangarFile, papiUnit: papiUnitFile, windsock: windsockFile };
const read = new Map<string, Model>();

/**
 * hangar: closed, its door to the front, HANGAR's size, which the game sizes to its place. papiUnit:
 * a light unit of a PAPI or VASI, its light left to the game. windsock: its group 'sock' stands on
 * its pivot, level to the front, as in a strong wind; the game turns it.
 */
export function airfieldModel(id: keyof typeof FILES): Model {
  let model = read.get(id);
  if (!model) read.set(id, model = parseModel(FILES[id]));
  return model;
}

/** The hangar model's walls, m: across its door, up to its roof and from its door to its back. */
export const HANGAR = { width: 22, height: 8, depth: 26 };
