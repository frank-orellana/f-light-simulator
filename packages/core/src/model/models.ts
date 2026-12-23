// The built-in models (packages/core/src/data/models), checked when loaded. Written by the
// model editor when it saves a new one; by hand, add its import and its name to the list.
import cadetJson from '../data/models/cadet.json' with { type: 'json' };
import footbridgeJson from '../data/models/footbridge.json' with { type: 'json' };
import kerbJson from '../data/models/kerb.json' with { type: 'json' };
import pillarJson from '../data/models/pillar.json' with { type: 'json' };
import slideJson from '../data/models/slide.json' with { type: 'json' };
import swingsJson from '../data/models/swings.json' with { type: 'json' };
import tyreWallJson from '../data/models/tyreWall.json' with { type: 'json' };
import { parseModel, type Model } from './model.ts';

export const MODELS: readonly Model[] = [cadetJson, footbridgeJson, kerbJson, pillarJson, slideJson, swingsJson, tyreWallJson].map(parseModel);
