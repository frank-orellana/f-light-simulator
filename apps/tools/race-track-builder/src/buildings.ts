// The map's own buildings, which came with its place: picked by where they stand, taken away, and
// put back. What is kept is a point (core props.ts, RemovedBuilding), never their number in the
// list, which changes when the place is built again.
import { buildingAt, isBuildingKind, takeAway } from '@f-light/core/buildings';
import { nextId, setScenery } from '@f-light/core/editor/edits';
import type { Structure } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';
import type { RemovedBuilding } from '@f-light/core/props';
import type { RaceTrack } from '@f-light/core/race/track';
import { localId } from './scopes.ts';

/** The highest part of a building. */
export const roofOf = (s: Structure) => s.ridge ?? s.top;

/** The first building a ray meets, by its place in the list; those taken away let it through. */
export function buildingOnRay(structures: readonly Structure[], from: Vec3, along: Vec3): number | undefined {
  let found: number | undefined, best = Infinity;
  structures.forEach((s, i) => {
    if (s.removed || !isBuildingKind(s.kind)) return;
    // In the building's own axes, from its middle: where the ray is between each pair of sides.
    const sin = Math.sin(s.heading ?? 0), cos = Math.cos(s.heading ?? 0);
    const dx = from[0] - s.x, dz = from[2] - s.z, bottom = s.ground ?? 0;
    const sides = [
      [dx * cos - dz * sin, along[0] * cos - along[2] * sin, s.width / 2],
      [from[1] - (bottom + roofOf(s)) / 2, along[1], (roofOf(s) - bottom) / 2],
      [dx * sin + dz * cos, along[0] * sin + along[2] * cos, s.length / 2],
    ];
    let near = 0, far = best;
    for (const [at, step, half] of sides) {
      if (Math.abs(step) < 1e-9) {
        if (Math.abs(at) > half) return;
        continue;
      }
      const a = (-half - at) / step, b = (half - at) / step;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near >= far) return;
    found = i;
    best = near;
  });
  return found;
}

/** The building with this place in the list, unless this track or its map took it away. */
export function standing(structures: Structure[], track: RaceTrack, index: string): Structure | undefined {
  const s = takeAway(structures, track.scenery?.removed)[Number(index)];
  return s && !s.removed ? s : undefined;
}

/** Takes a building away, on the map or only in this race. */
export function removeBuilding(track: RaceTrack, s: Structure, permanent: boolean): RaceTrack {
  if (!isBuildingKind(s.kind)) return track;
  const removed = track.scenery?.removed ?? [];
  const used = [...removed, ...(track.scenery?.objects ?? []), ...(track.scenery?.roads ?? [])];
  const mm = (v: number) => Math.round(v * 1000) / 1000;
  const id = (permanent ? 'map/' : '') + nextId(used.map((b) => localId(b.id)), 'b');
  return setScenery(track, { removed: [...removed, { id, kind: s.kind, position: [mm(s.x), mm(s.ground ?? 0), mm(s.z)] }] });
}
export const restoreBuilding = (track: RaceTrack, id: string) =>
  setScenery(track, { removed: track.scenery?.removed?.filter((b) => b.id !== id) });

/** Those with no building over their point any more: the place was built again without it. */
export const withNoBuilding = (structures: readonly Structure[], removed: readonly RemovedBuilding[] = []) =>
  removed.filter(({ position: [x, , z] }) => buildingAt(structures, x, z) === undefined);
