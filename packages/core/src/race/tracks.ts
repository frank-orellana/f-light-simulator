// The built-in race tracks (packages/core/src/data/tracks), checked when loaded, and who may
// fly them.
import { raceCatalog } from './catalog.ts';
import townStripLoop from '../data/tracks/town-strip-loop.json' with { type: 'json' };
import marshfieldTreePylons from '../data/tracks/marshfield-tree-pylons.json' with { type: 'json' };
import townKarting from '../data/tracks/town-karting.json' with { type: 'json' };
import '../model/models.ts'; // the kinds their scenery uses
import { parseTrack, type RaceTrack } from './track.ts';

export const TRACKS: readonly RaceTrack[] = [parseTrack(townStripLoop), parseTrack(marshfieldTreePylons), parseTrack(townKarting)];

export { raceAircraft } from './catalog.ts';
export const { setTestTrack, isTestTrack, findTrack, tracksOn, canRace } = raceCatalog(TRACKS);
