// Trying a track from the track builder (docs/RACING.md, "Track builder"): the track as it
// is being built, made into a run that starts where the builder says. The game flies it
// as a test track (race/tracks.ts setTestTrack): nothing is kept, nothing is reported.
import type { RaceTrack } from '../race/track.ts';

/** Metres before the gate where a run from a gate starts, flying at the gate's height. */
export const RUN_UP = 30;

/** The track from one of its slots: that slot alone (the game picks a slot at random). */
export function testFromSlot(track: RaceTrack, slotId: string): RaceTrack {
  const slot = track.slots.find((s) => s.id === slotId);
  if (!slot) return track;
  return { ...track, slots: [slot] };
}

/**
 * The track from course step `index`: a flying start RUN_UP metres before that gate, on
 * its way through it, at the height of its middle (above a bar passed over, beside a pole's
 * middle). From the first step it is the whole track; from a later one, a single run from
 * there to the end of the course, and on a circuit back through the start/finish.
 */
export function testFromStep(track: RaceTrack, index: number, groundAt: (x: number, z: number) => number): RaceTrack {
  const step = track.sequence[index];
  const gate = step && track.gates.find((g) => g.id === step.gate);
  if (!gate) return track;
  const heading = gate.heading + (step.reverse ? Math.PI : 0);
  const x = gate.position[0] - Math.sin(heading) * RUN_UP;
  const z = gate.position[2] - Math.cos(heading) * RUN_UP;
  const through = gate.kind === 'bar' && (gate.side ?? 'above') === 'above' ? gate.height + 1.5 : gate.height / 2;
  const agl = Math.max(1, gate.position[1] + through - groundAt(x, z));
  const slot = { id: 'test', position: [x, 0, z] as [number, number, number], heading, agl };
  const from = track.sequence.slice(index);
  if (index > 0) {
    const { waypoints: _beforeSpawn, ...first } = from[0];
    from[0] = first;
  }
  const sequence = index > 0 && track.layout === 'circuit' ? [...from, track.sequence[0]] : from;
  const run = index > 0
    ? { layout: 'oneWay' as const, format: 'laps' as const, laps: 1 }
    : {};
  return { ...track, ...run, start: 'flying', sequence, slots: [slot] };
}

/**
 * The test track in a URL's hash (#test-track=n:…), as the builder sends it to the game.
 * n counts the sends, so sending the same track again changes the hash and flies it again.
 */
export const TEST_TRACK_HASH = 'test-track';
export const testTrackHash = (track: RaceTrack, n = 0) =>
  `#${TEST_TRACK_HASH}=${n}:${encodeURIComponent(JSON.stringify(track))}`;
/** The test track's JSON in a hash, or null (parse it with parseTrack). */
export function readTestTrackHash(hash: string): unknown {
  const prefix = `#${TEST_TRACK_HASH}=`;
  if (!hash.startsWith(prefix)) return null;
  try {
    const rest = hash.slice(prefix.length);
    return JSON.parse(decodeURIComponent(rest.slice(rest.indexOf(':') + 1)));
  } catch {
    return null;
  }
}
