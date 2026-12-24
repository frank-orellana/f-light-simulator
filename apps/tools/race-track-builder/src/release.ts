// What releasing a race or a map's scenery changes, and whether the race works with the scenery it
// would go out on (ReleaseReview.vue shows it).
import { trackToJson } from '@f-light/core/editor/trackJson';
import { parseMapObjects, type MapObjects } from '@f-light/core/props';
import type { TrackProblem } from '@f-light/core/race/check';
import type { RaceTrack } from '@f-light/core/race/track';

export interface Count { added: number; changed: number; removed: number }
export interface Changes {
  objects?: Count; roads?: Count; removed?: Count; gates?: Count;
  /** Start slots, gate order or settings. */
  rules?: boolean;
  /** The game has no such race yet. */
  fresh?: boolean;
}

function count(was: readonly { id: string }[] = [], now: readonly { id: string }[] = []): Count | undefined {
  const old = new Map(was.map((o) => [o.id, JSON.stringify(o)]));
  const n: Count = { added: 0, changed: 0, removed: 0 };
  for (const o of now) {
    const before = old.get(o.id);
    if (before === undefined) n.added++;
    else if (before !== JSON.stringify(o)) n.changed++;
    old.delete(o.id);
  }
  n.removed = old.size;
  return n.added || n.changed || n.removed ? n : undefined;
}

/** Scenery as its file has it once saved: a tilt of 0 or a scale of 1 set by hand is no change. */
export function sceneryJson(layer: MapObjects): string {
  try {
    return JSON.stringify(parseMapObjects(layer));
  } catch {
    return JSON.stringify(layer); // broken: saving says what
  }
}
export function sceneryChanges(was?: MapObjects, now?: MapObjects): Changes {
  const [a, b] = [was, now].map((layer) => (layer ? JSON.parse(sceneryJson(layer)) as MapObjects : undefined));
  return { objects: count(a?.objects, b?.objects), roads: count(a?.roads, b?.roads), removed: count(a?.removed, b?.removed) };
}

export function raceChanges(was: RaceTrack | null, now: RaceTrack): Changes {
  if (!was) return { fresh: true };
  // Both as their files have them, so that rounding and the order of the keys do not count.
  [was, now] = [was, now].map((t) => JSON.parse(trackToJson(t)) as RaceTrack);
  const rules = (t: RaceTrack) => trackToJson({ ...t, gates: [], scenery: undefined });
  return { gates: count(was.gates, now.gates), ...sceneryChanges(was.scenery, now.scenery), rules: rules(was) !== rules(now) };
}
export interface RaceCheck {
  problems: TrackProblem[];
  /** It fails on the released scenery and passes on the draft: the two must go together. */
  needsDraft: boolean;
  /** It passes now, but the scenery draft would break it. */
  breaksLater: boolean;
}
const fails = (problems: readonly TrackProblem[]) => problems.some((p) => p.level === 'error');

/** Checks a race on the scenery it goes out on: the draft released with it, else the released one. */
export function checkRelease(check: (scenery: MapObjects) => TrackProblem[], live: MapObjects, draft: MapObjects | null, together: boolean): RaceCheck {
  const problems = check(together && draft ? draft : live);
  if (together || !draft) return { problems, needsDraft: false, breaksLater: false };
  const later = fails(check(draft));
  return { problems, needsDraft: fails(problems) && !later, breaksLater: !fails(problems) && later };
}
