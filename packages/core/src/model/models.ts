// The built-in models (packages/core/src/data/models), checked when loaded. Written by the
// model editor when it saves a new one; by hand, add its import and its name to the list.
import footbridgeJson from '../data/models/footbridge.json' with { type: 'json' };
import kerbJson from '../data/models/kerb.json' with { type: 'json' };
import pillarJson from '../data/models/pillar.json' with { type: 'json' };
import tyreWallJson from '../data/models/tyreWall.json' with { type: 'json' };
import { parseModel, type Model } from './model.ts';

export const MODELS: readonly Model[] = [footbridgeJson, kerbJson, pillarJson, tyreWallJson].map(parseModel);
