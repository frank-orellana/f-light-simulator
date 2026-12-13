// The built-in race tracks (packages/core/src/data/tracks), checked when loaded.
import townStripLoop from '../data/tracks/town-strip-loop.json' with { type: 'json' };
import { parseTrack, type RaceTrack } from './track.ts';

export const TRACKS: readonly RaceTrack[] = [parseTrack(townStripLoop)];

export const findTrack = (id: string): RaceTrack | undefined => TRACKS.find((t) => t.id === id);

/** The built-in tracks on a map, in list order. */
export const tracksOn = (mapId: string): RaceTrack[] => TRACKS.filter((t) => t.map === mapId);
