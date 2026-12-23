// Both the runtime and the source-file checks use the same lookup and eligibility rules.
import { AIRCRAFT, isFlyable, offeredIn, type AircraftSpec } from '../aircraft.ts';
import { fitsTrack, type RaceTrack } from './track.ts';

/**
 * The aircraft that may race this track: flyable, offered in race mode, and fitting through
 * its smallest gate (fitsTrack). The track's suggested ones first, in its order.
 */
export function raceAircraft(track: RaceTrack): AircraftSpec[] {
  const ok = AIRCRAFT.filter((a) => isFlyable(a) && offeredIn(a, 'race') && fitsTrack(a.span, track));
  const rank = (a: AircraftSpec) => { const i = track.suggested?.indexOf(a.id) ?? -1; return i < 0 ? Infinity : i; };
  return ok.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(({ a }) => a);
}

export function raceCatalog(TRACKS: readonly RaceTrack[]) {
  /**
   * A track being tried from the track builder (dev only): found before a built-in one with the
   * same id, so a built-in track can be flown as it is being changed. null: none.
   */
  let testTrack: RaceTrack | null = null;
  function setTestTrack(track: RaceTrack | null) {
    testTrack = track;
  }
  const isTestTrack = (id: string) => testTrack?.id === id;

  const findTrack = (id: string): RaceTrack | undefined =>
    (testTrack?.id === id ? testTrack : undefined) ?? TRACKS.find((t) => t.id === id);

  /** The built-in tracks on a map, in list order. */
  const tracksOn = (mapId: string): RaceTrack[] => TRACKS.filter((t) => t.map === mapId);
  /** Whether a race can start: a known track and an aircraft that may race it. */
  function canRace(trackId: string | undefined, aircraft: string | undefined) {
    const track = trackId ? findTrack(trackId) : undefined;
    return !!track && !!aircraft && raceAircraft(track).some((a) => a.id === aircraft);
  }
  return { setTestTrack, isTestTrack, findTrack, tracksOn, canRace };
}
