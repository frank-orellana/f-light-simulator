// The built-in models (packages/core/src/data/models), checked when loaded.
import footbridge from '../data/models/footbridge.json' with { type: 'json' };
import kerb from '../data/models/kerb.json' with { type: 'json' };
import pillar from '../data/models/pillar.json' with { type: 'json' };
import tyreWall from '../data/models/tyreWall.json' with { type: 'json' };
import { parseModel, type Model } from './model.ts';

export const MODELS: readonly Model[] = [kerb, tyreWall, footbridge, pillar].map(parseModel);
