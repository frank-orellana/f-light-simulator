// The built-in race tracks (packages/core/src/data/tracks), checked when loaded, and who may
// fly them.
import { AIRCRAFT, isFlyable, offeredIn, type AircraftSpec } from '../aircraft.ts';
import townStripLoop from '../data/tracks/town-strip-loop.json' with { type: 'json' };
import marshfieldTreePylons from '../data/tracks/marshfield-tree-pylons.json' with { type: 'json' };
import townKarting from '../data/tracks/town-karting.json' with { type: 'json' };
import { fitsTrack, parseTrack, type RaceTrack } from './track.ts';

export const TRACKS: readonly RaceTrack[] = [parseTrack(townStripLoop), parseTrack(marshfieldTreePylons), parseTrack(townKarting)];

/**
 * A track being tried from the track builder (dev only): found before a built-in one with the
 * same id, so a built-in track can be flown as it is being changed. null: none.
 */
let testTrack: RaceTrack | null = null;
export function setTestTrack(track: RaceTrack | null) {
  testTrack = track;
}
export const isTestTrack = (id: string) => testTrack?.id === id;

export const findTrack = (id: string): RaceTrack | undefined =>
  (testTrack?.id === id ? testTrack : undefined) ?? TRACKS.find((t) => t.id === id);

/** The built-in tracks on a map, in list order. */
export const tracksOn = (mapId: string): RaceTrack[] => TRACKS.filter((t) => t.map === mapId);

/**
 * The aircraft that may race this track: flyable, offered in race mode, and fitting through
 * its smallest gate (fitsTrack). The track's suggested ones first, in its order.
 */
export function raceAircraft(track: RaceTrack): AircraftSpec[] {
  const ok = AIRCRAFT.filter((a) => isFlyable(a) && offeredIn(a, 'race') && fitsTrack(a.span, track));
  const rank = (a: AircraftSpec) => { const i = track.suggested?.indexOf(a.id) ?? -1; return i < 0 ? Infinity : i; };
  return ok.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(({ a }) => a);
}

/** Whether a race can start: a known track and an aircraft that may race it. */
export function canRace(trackId: string | undefined, aircraft: string | undefined) {
  const track = trackId ? findTrack(trackId) : undefined;
  return !!track && !!aircraft && raceAircraft(track).some((a) => a.id === aircraft);
}
