// The model files of the aircraft that fly in the game, for what it draws of one at once, while the glTF
// file with the full detail loads (apps/web render/lowModel.ts). Apart from the catalogue (models.ts),
// which the game does not carry: these are some 17 KB compressed in all.
import cadet from '../data/models/cadet.json' with { type: 'json' };
import floatplane from '../data/models/floatplane.json' with { type: 'json' };
import heliPiston from '../data/models/heliPiston.json' with { type: 'json' };
import heliTrainer from '../data/models/heliTrainer.json' with { type: 'json' };
import kestrel from '../data/models/kestrel.json' with { type: 'json' };
import racer from '../data/models/racer.json' with { type: 'json' };
import tourer from '../data/models/tourer.json' with { type: 'json' };
import whoop from '../data/models/whoop.json' with { type: 'json' };
import { parseModel, type Model } from './model.ts';

const files = new Map<string, unknown>([cadet, floatplane, heliPiston, heliTrainer, kestrel, racer, tourer, whoop].map((file) => [file.id, file]));
const read = new Map<string, Model>();

/** The model file behind an aircraft look's model, 'aircraft/<id>'; undefined: none here. */
export function flyableModel(name: string): Model | undefined {
  const id = name.replace(/^aircraft\//, ''), file = files.get(id);
  if (!read.has(id) && file) read.set(id, parseModel(file));
  return read.get(id);
}
