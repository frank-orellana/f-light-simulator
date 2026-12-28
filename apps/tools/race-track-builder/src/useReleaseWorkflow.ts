// Draft/released workflow, version compare/merge, save/send, release review, and import/export (extracted from App.vue).
import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { checkTrack as checkCourse, type TrackProblem } from '@f-light/core/race/check';
import type { TrackIssue } from '@f-light/core/editor/checks';
import type { History } from '@f-light/core/editor/history';
import { trackToJson } from '@f-light/core/editor/trackJson';
import type { FieldMap } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';
import { parseMapObjects, type MapObjects, type RoadPoint } from '@f-light/core/props';
import { parseTrackDraft, type RaceTrack } from '@f-light/core/race/track';
import { withNoBuilding } from './buildings';
import type { Compared } from './CompareVersions.vue';
import { compareRace, compareScenery, mergeRace, mergeScenery, sameRace, type Choices, type Difference, type Side } from './merge';
import { movedBetween, pairedAfter } from './moves';
import { checkRelease, raceChanges, sceneryChanges, sceneryJson } from './release';
import type { Part } from './ReleaseReview.vue';
import { combine, separate } from './scopes';
import type { Selection, Viewport } from './viewport';
import type { t } from './i18n';

export interface Entry {
  track: RaceTrack;
  token: string;
  draft: boolean;
  released: boolean;
  stale: boolean;
  live: RaceTrack | null;
  from: RaceTrack | null;
}
export interface MapEntry {
  paired: string | null;
  layer: MapObjects;
  live: MapObjects;
  from: MapObjects | null;
  token: string;
  draft: boolean;
  stale: boolean;
}
// ---- The race and the map's scenery, each with its own draft ----
export type Version = 'draft' | 'released';
export type State = 'unsaved' | 'conflict' | 'released' | 'changes' | 'draft';
// ---- Changed elsewhere (CompareVersions.vue) ----
/** Another version of a part. was: the one both began from; null: not known. released: it is the released one. */
export interface Against<T> { was: T | null; theirs: T; released: boolean }

/** The race as the game has it, if it does. */
export const releasedOf = (entry?: Entry) => entry?.live ?? (entry?.released && !entry.draft ? entry.track : null);
export const stateOf = (entry?: Pick<Entry, 'draft' | 'released' | 'stale'>, unsaved = false): State =>
  (entry?.stale ? 'conflict' : !entry || unsaved ? 'unsaved' : !entry.draft ? 'released' : entry.released ? 'changes' : 'draft');
export const sameScenery = (a: MapObjects, b: MapObjects) => sceneryJson(a) === sceneryJson(b);

export interface ReleaseWorkflowDeps {
  tb: ComputedRef<typeof t.builder>;
  entries: ShallowRef<Entry[]>;
  current: ComputedRef<Entry | undefined>;
  working: ShallowRef<MapEntry>;
  edits: History<RaceTrack>;
  track: ShallowRef<RaceTrack>;
  edited: ShallowRef<RaceTrack>;
  mapOnly: Ref<boolean>;
  mapIds: Ref<string[]>;
  busy: Ref<boolean>;
  message: Ref<string>;
  issues: ComputedRef<TrackIssue[]>;
  saveable: ComputedRef<boolean>;
  getMap: () => FieldMap | undefined;
  getViewport: () => Viewport | undefined;
  mapName: (id: string) => string;
  itemIn: (t: RaceTrack, s: Selection) => unknown;
  pick: (next: Selection | null, add?: boolean, keep?: Selection[]) => void;
  show: (next: RaceTrack) => void;
  edit: (next: RaceTrack) => void;
  setPreview: (next: 'race' | 'free' | 'released') => void;
  focusSelection: () => void;
  fetchTracks: () => Promise<Entry[]>;
  fetchMap: (id: string) => Promise<MapEntry>;
  open: (next: RaceTrack) => Promise<boolean>;
  openMap: (id: string) => Promise<boolean>;
  addressOf: (id: string) => void;
}

export function useReleaseWorkflow(deps: ReleaseWorkflowDeps) {
  /** The scenery worked on: seen, checked and flown with. Without a draft both are the same. */
  const version = ref<Version>('draft');
  /** Changes to the draft scenery not saved yet, kept while the released one is shown. */
  const held = shallowRef<MapObjects | null>(null);
  /** Saved by someone else under changes not saved here: compared before saving over it. */
  const clashes = shallowRef<{ race?: Against<RaceTrack>; scenery?: Against<MapObjects> }>({});
  const comparing = ref(false);
  const choices = ref<Record<Part, Choices>>({ race: {}, scenery: {} });
  // ---- Releasing (ReleaseReview.vue) ----
  const reviewing = ref(false);
  const ticks = ref<Record<Part, boolean>>({ race: false, scenery: false });
  const importInput = ref<HTMLInputElement>();

  /** The saved scenery what is shown started from. */
  const layer = computed(() => (version.value === 'released' ? deps.working.value.live : deps.working.value.layer));
  /** Both as they would be saved now, whichever scenery is shown. */
  const parts = computed(() => {
    const { course, scenery } = separate(deps.edited.value, layer.value);
    return { course, scenery: version.value === 'released' ? held.value ?? deps.working.value.layer : scenery };
  });
  /** The race as saved, written the way an edit of it would be. */
  const savedJson = computed(() => deps.current.value?.track.map === deps.edited.value.map
    ? trackToJson(separate(combine(deps.current.value.track, layer.value), layer.value).course) : null);
  const loaded = computed(() => !!deps.working.value.token && deps.working.value.layer.map === deps.edited.value.map);
  const dirtyRace = computed(() => loaded.value && !deps.mapOnly.value && trackToJson(parts.value.course) !== savedJson.value);
  const dirtyScenery = computed(() => loaded.value && !sameScenery(parts.value.scenery, deps.working.value.layer));
  const dirty = computed(() => dirtyRace.value || dirtyScenery.value);
  const raceDraft = computed(() => !deps.mapOnly.value && (dirtyRace.value || !!deps.current.value?.draft));
  const sceneryDraft = computed(() => dirtyScenery.value || deps.working.value.draft);

  /** What each part has to be compared with first: a clash, then the released one that changed under the draft. */
  const against = computed(() => {
    const row = deps.current.value, map = deps.working.value;
    return {
      race: (dirtyRace.value && clashes.value.race) || (row?.stale && row.live ? { was: row.from, theirs: row.live, released: true } : undefined),
      scenery: (dirtyScenery.value && clashes.value.scenery) || (map.stale ? { was: map.from, theirs: map.live, released: true } : undefined),
    };
  });

  const raceState = computed(() => (against.value.race ? 'conflict' : stateOf(deps.current.value, dirtyRace.value)));
  const sceneryState = computed(() => against.value.scenery ? 'conflict' : stateOf({ ...deps.working.value, released: true }, dirtyScenery.value));

  /** What moved between the two since the last release, and the race the scenery is tied to by it (moves.ts). */
  const sides = computed(() => ({
    released: { map: deps.working.value.live, race: releasedOf(deps.current.value)?.scenery },
    saved: { map: deps.working.value.layer, race: deps.current.value?.track.scenery },
    now: { map: parts.value.scenery, race: parts.value.course.scenery },
  }));
  const moved = computed(() => movedBetween(sides.value.released, sides.value.now));
  const tiedTo = computed(() => {
    if (deps.mapOnly.value) return deps.working.value.paired;
    try {
      return pairedAfter(deps.working.value.paired, deps.track.value.id, sides.value.released, sides.value.saved, sides.value.now);
    } catch {
      return deps.working.value.paired; // to a second race: saving says so
    }
  });
  const tiedHere = computed(() => !deps.mapOnly.value && tiedTo.value === deps.track.value.id);

  function setVersion(next: Version) {
    if (next === version.value || (next === 'released' && tiedHere.value)) return;
    const { course, scenery } = parts.value;
    const unsaved = dirtyScenery.value;
    deps.pick(null);
    deps.setPreview('race');
    version.value = next;
    held.value = next === 'released' && unsaved ? scenery : null;
    deps.edits.reset(combine(course, next === 'released' ? deps.working.value.live : scenery));
    deps.show(deps.edits.value);
  }

  const compared = computed<Compared[]>(() => {
    if (!comparing.value) return [];
    const { race, scenery } = against.value;
    return [
      ...(race ? [{ part: 'race' as const, name: deps.track.value.id, released: race.released, differences: compareRace(race.was, parts.value.course, race.theirs) }] : []),
      ...(scenery ? [{ part: 'scenery' as const, name: deps.mapName(deps.track.value.map), released: scenery.released, differences: compareScenery(scenery.was, parts.value.scenery, scenery.theirs) }] : []),
    ];
  });

  function choose(part: Part, keys: string[], side: Side) {
    choices.value = { ...choices.value, [part]: { ...choices.value[part], ...Object.fromEntries(keys.map((k) => [k, side])) } };
  }

  function compare() {
    if (deps.busy.value) return;
    setVersion('draft');
    comparing.value = true;
  }

  /** Finds what was saved under the unsaved changes here since these versions. */
  function findClashes(race: RaceTrack | null, scenery: MapObjects) {
    const saved = deps.current.value?.track;
    clashes.value = {
      race: dirtyRace.value && saved && !(race && sameRace(race, saved)) ? { was: race, theirs: saved, released: false } : undefined,
      scenery: dirtyScenery.value && !sameScenery(scenery, deps.working.value.layer) ? { was: scenery, theirs: deps.working.value.layer, released: false } : undefined,
    };
    choices.value = { race: {}, scenery: {} };
  }

  /** Reads the saved versions again after a refused save. Changes made here stay; what is unchanged here is taken from there. */
  async function refresh() {
    const id = deps.track.value.id, mapId = deps.track.value.map;
    const [rows, entry] = await Promise.all([deps.fetchTracks(), deps.fetchMap(mapId)]);
    if (deps.track.value.id !== id || deps.track.value.map !== mapId) return;
    setVersion('draft');
    const was = { race: deps.current.value?.track ?? null, scenery: deps.working.value.layer };
    const mine = parts.value, race = dirtyRace.value, scenery = dirtyScenery.value;
    deps.entries.value = rows;
    deps.working.value = entry;
    deps.edits.reset(combine(race || deps.mapOnly.value ? mine.course : deps.current.value?.track ?? mine.course, scenery ? mine.scenery : entry.layer));
    deps.pick(null);
    deps.show(deps.edits.value);
    findClashes(was.race, was.scenery);
  }

  /** Saves the versions put together, as drafts that go on from what they were compared with. */
  async function applyMerge() {
    const { race, scenery } = against.value;
    const now = parts.value;
    const course = race ? mergeRace(now.course, race.theirs, compareRace(race.was, now.course, race.theirs), choices.value.race) : now.course;
    const layerNow = scenery ? mergeScenery(scenery.theirs, compareScenery(scenery.was, now.scenery, scenery.theirs), choices.value.scenery) : now.scenery;
    comparing.value = false;
    deps.pick(null);
    deps.edits.reset(combine(course, layerNow)); // no undo past it: that would drop the other version again
    deps.show(deps.edits.value);
    clashes.value = {};
    choices.value = { race: {}, scenery: {} };
    const tied = deps.working.value.paired === deps.track.value.id && !deps.mapOnly.value;
    const rebase: Part[] = [...(race?.released ? ['race' as const] : []), ...(scenery?.released ? ['scenery' as const] : [])];
    const changed = { race: dirtyRace.value || !!race?.released, scenery: dirtyScenery.value || !!scenery?.released };
    if (!changed.race && !changed.scenery) return;
    await send(false, changed.race || tied, changed.scenery || tied, rebase);
  }

  /** Leaves the comparison to look at a thing; the choices so far stay. */
  function showDifference(part: Part, d: Difference) {
    comparing.value = false;
    const item = (d.mine ?? d.theirs ?? d.was) as { position?: Vec3; points?: RoadPoint[] };
    const inTrack = part === 'scenery' ? 'map/' + d.id : d.id;
    const sel: Selection | null = d.what === 'gate' || d.what === 'slot' || d.what === 'object' ? { type: d.what, id: inTrack } : null;
    deps.pick(sel && deps.itemIn(deps.track.value, sel) ? sel : null);
    const at = item.position ?? item.points?.[0]?.position;
    const viewport = deps.getViewport();
    if (at && viewport) viewport.focus([at[0], Math.max(at[1], viewport.groundAt(at[0], at[2])), at[2]], 25);
  }

  // ---- Saving ----
  /** Saves the race and the scenery, whichever changed. */
  async function save() {
    if (deps.busy.value || !dirty.value) return false;
    if ((against.value.race && !against.value.race.released) || (against.value.scenery && !against.value.scenery.released)) {
      compare();
      return false;
    }
    try {
      pairedAfter(deps.working.value.paired, deps.track.value.id, sides.value.released, sides.value.saved, sides.value.now);
    } catch {
      deps.message.value = deps.tb.value.props.paired(deps.working.value.paired!);
      return false;
    }
    // Tied, both are saved, so that the server sees when nothing moved any more.
    const tied = deps.working.value.paired === deps.track.value.id;
    return send(false, dirtyRace.value || (tied && !deps.mapOnly.value), dirtyScenery.value || tied);
  }

  /** Saves these parts, or releases them as saved, and takes in what the server has after. */
  async function send(releaseFlag: boolean, race: boolean, scenery: boolean, rebase: Part[] = []) {
    if (deps.busy.value) return false;
    const entry = deps.current.value;
    const { id, map: mapId } = deps.edited.value;
    const now = parts.value;
    deps.busy.value = true;
    deps.message.value = releaseFlag ? deps.tb.value.releasing : deps.tb.value.saving;
    try {
      const res = await fetch('/builder-api/tracks/' + encodeURIComponent(id), {
        method: releaseFlag ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Track-Revision': entry?.token ?? 'new' },
        body: JSON.stringify({
          map: mapId, mapToken: deps.working.value.token, includeMap: scenery, includeCourse: race, rebase,
          reviewed: releaseFlag && scenery ? deps.entries.value.filter(row => releasedOf(row)?.map === mapId)
            .map(row => row.track.id + ':' + row.token).sort() : undefined,
          course: !releaseFlag && race ? JSON.parse(trackToJson(now.course)) : undefined,
          scenery: !releaseFlag && scenery ? now.scenery : undefined,
        }),
      });
      if (res.status === 422) throw new Error(deps.tb.value.deliveryFailed);
      if (res.status === 409) {
        await refresh();
        if (against.value.race || against.value.scenery) comparing.value = true;
        throw new Error(deps.tb.value.conflict);
      }
      if (!res.ok) throw new Error(deps.tb.value.invalidDraft);
      const { token, map: after } = await res.json() as { token: string; map: MapEntry };
      if (race) {
        const updated = {
          track: now.course, token, draft: !releaseFlag, released: releaseFlag || !!entry?.released,
          stale: !!entry?.stale && !rebase.includes('race'), live: releaseFlag ? null : releasedOf(entry),
          from: releaseFlag ? null : entry?.draft && !rebase.includes('race') ? entry.from : releasedOf(entry),
        };
        deps.entries.value = entry ? deps.entries.value.map((row) => row === entry ? updated : row) : [...deps.entries.value, updated];
      }
      if (deps.track.value.map === mapId) {
        deps.working.value = after;
        if (held.value && sameScenery(held.value, after.layer)) held.value = null;
        // The draft shown as "released" until now is the released one: nothing left to choose from.
        if (releaseFlag && scenery && version.value === 'released') {
          version.value = 'draft';
          deps.edits.reset(combine(now.course, after.layer));
          deps.show(deps.edits.value);
        }
        if (!deps.mapOnly.value && deps.track.value.id === id) deps.addressOf(id);
      }
      const name = deps.tb.value.partNames(race ? id : null, scenery ? deps.mapName(mapId) : null);
      deps.message.value = releaseFlag ? deps.tb.value.released(name) : deps.tb.value.saved(name);
      return true;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      deps.message.value = releaseFlag ? deps.tb.value.releaseFailed(why) : deps.tb.value.saveFailed(why);
      return false;
    } finally {
      deps.busy.value = false;
    }
  }

  /** Why a part cannot go now. Tied, neither goes without the other. */
  const stops = computed(() => {
    const race = against.value.race ? 'stale' : deps.saveable.value ? null : 'issues';
    const scenery = against.value.scenery ? 'stale' : tiedTo.value && !tiedHere.value ? 'elsewhere' : null;
    return { race: race ?? (tiedHere.value && scenery ? 'tied' : null), scenery: scenery ?? (tiedHere.value && race ? 'tied' : null) } as const;
  });

  function tick(part: Part, on: boolean) {
    ticks.value = tiedHere.value ? { race: on, scenery: on } : { ...ticks.value, [part]: on };
  }

  /** The race goes with the draft scenery when that is what is shown; only: just this part, from Geodata. */
  function reviewRelease(only?: Part) {
    if (!deps.getMap() || deps.busy.value) return;
    const race = raceDraft.value && !stops.value.race, scenery = sceneryDraft.value && !stops.value.scenery;
    ticks.value = tiedHere.value ? { race: race && scenery, scenery: race && scenery }
      : { race: race && only !== 'scenery', scenery: scenery && (only ? only === 'scenery' : version.value === 'draft') };
    reviewing.value = true;
  }

  const checkOn = (course: RaceTrack, scenery: MapObjects) => checkCourse(course, { ...deps.getMap()!, objects: scenery }).problems;
  const raceCheck = computed(() => (reviewing.value && ticks.value.race
    ? checkRelease((scenery) => checkOn(parts.value.course, scenery), deps.working.value.live, sceneryDraft.value ? parts.value.scenery : null, ticks.value.scenery) : null));
  /** Every released race on the map as the game has it, on the scenery about to change under it. */
  const othersChecked = computed(() => (!reviewing.value || !ticks.value.scenery ? [] : deps.entries.value.flatMap((row) => {
    const live = releasedOf(row);
    return live?.map === deps.track.value.map ? [{ id: live.id, problems: checkOn(live, parts.value.scenery), olderCopy: row.draft }] : [];
  })).filter((row) => !ticks.value.race || row.id !== deps.track.value.id));

  const reviewed = computed(() => {
    const map = deps.getMap();
    return {
      race: raceDraft.value ? {
        id: deps.track.value.id, stop: stops.value.race, issues: deps.issues.value.filter((i) => i.level === 'error'),
        changes: raceChanges(releasedOf(deps.current.value), parts.value.course), check: raceCheck.value,
      } : null,
      scenery: sceneryDraft.value ? {
        map: deps.mapName(deps.track.value.map), stop: stops.value.scenery, tiedTo: tiedTo.value,
        changes: sceneryChanges(deps.working.value.live, parts.value.scenery), checks: othersChecked.value,
        lost: map ? withNoBuilding(map.structures, parts.value.scenery.removed).length : 0,
      } : null,
      moved: tiedHere.value ? moved.value : [],
    };
  });

  async function release() {
    const { race, scenery } = ticks.value;
    reviewing.value = false;
    if (dirty.value && !await save()) return;
    await send(true, race, scenery);
  }

  /** Leaves the review for the place of a problem, opening its race if it is another one. */
  async function showProblem(id: string, p: TrackProblem) {
    reviewing.value = false;
    if (deps.current.value?.track.id !== id && (deps.mapOnly.value || deps.track.value.id !== id)) {
      const entry = deps.entries.value.find(row => row.track.id === id);
      if (!entry || !await deps.open(entry.track)) return;
    }
    const sel: Selection | null = p.gate ? { type: 'gate', id: p.gate } : p.slot ? { type: 'slot', id: p.slot } : null;
    if (sel && deps.itemIn(deps.track.value, sel)) {
      deps.pick(sel);
      deps.focusSelection();
    }
    // The spot itself, such as what is in the way. Outside the area `at` has no height: stay on the gate.
    if (p.at && p.code !== 'outsideArea' && p.code !== 'outsideGroundView') deps.getViewport()?.focus(p.at, 25);
  }

  async function openTied(id: string) {
    reviewing.value = false;
    const entry = deps.entries.value.find(row => row.track.id === id);
    if (entry) await deps.open(entry.track);
  }

  function reviewLink() {
    const url = new URL(location.href);
    const part = url.searchParams.get('review');
    if (part !== 'race' && part !== 'scenery') return;
    url.searchParams.delete('review');
    window.history.replaceState(null, '', url);
    reviewRelease(part);
  }

  /** The race, or with none open the map's scenery as shown. */
  function exportJson() {
    const { course, scenery } = separate(deps.edited.value, layer.value);
    const [name, json] = deps.mapOnly.value ? [deps.track.value.map + '-scenery', JSON.stringify(scenery, null, 2) + '\n'] : [deps.track.value.id, trackToJson(course)];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = `${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** A map's scenery from a file, in place of the draft's: one step to undo. */
  async function importScenery(next: MapObjects) {
    if (!deps.mapIds.value.includes(next.map)) throw new Error(next.map);
    if (deps.track.value.map !== next.map && !await deps.openMap(next.map)) return;
    setVersion('draft');
    deps.edit(combine(parts.value.course, next));
    deps.message.value = deps.tb.value.sceneryImported(deps.mapName(next.map));
  }

  async function importJson(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      if (json.gates) await deps.open(parseTrackDraft(json));
      else await importScenery(parseMapObjects(json));
    } catch (err) {
      deps.message.value = deps.tb.value.importFailed(err instanceof Error ? err.message : String(err));
    } finally {
      (e.target as HTMLInputElement).value = '';
    }
  }

  function resetMapState() {
    version.value = 'draft';
    held.value = null;
    clashes.value = {};
    choices.value = { race: {}, scenery: {} };
  }

  return {
    version,
    held,
    layer,
    parts,
    dirtyRace,
    dirtyScenery,
    dirty,
    raceDraft,
    sceneryDraft,
    raceState,
    sceneryState,
    moved,
    tiedTo,
    tiedHere,
    setVersion,
    against,
    comparing,
    choices,
    compared,
    choose,
    compare,
    findClashes,
    refresh,
    applyMerge,
    showDifference,
    save,
    reviewing,
    ticks,
    stops,
    tick,
    reviewRelease,
    reviewed,
    release,
    showProblem,
    openTied,
    reviewLink,
    exportJson,
    importInput,
    importJson,
    resetMapState,
  };
}
