// The model file of the RC pilot's radio, for the game to draw it (apps/web render/radioModel.ts).
// Apart from the catalogue, which the game does not carry, as flyable.ts: some 2 KB compressed.
import file from '../data/models/radioController.json' with { type: 'json' };
import { parseModel, type Model } from './model.ts';

let read: Model | undefined;

/** Its groups stickLeft and stickRight stand on the pivots of the sticks, which point along +z. */
export const radioModel = (): Model => read ??= parseModel(file);
