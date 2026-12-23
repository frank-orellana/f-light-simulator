// State the pages share: the places list, the builder version, the game's dev server, sources,
// and the build that is running (one at a time), polled while it runs.
import { reactive } from 'vue';
import { api } from './api.ts';
import type { BatchJob, BuildJob, PlaceRow, ProbeResult, Source } from './types.ts';

export const store = reactive({
  places: [] as PlaceRow[],
  builderVersion: 0,
  gameUp: false,
  builderUp: false,
  sources: [] as Source[],
  build: null as BuildJob | null,
  batch: null as BatchJob | null,
  /** Coverage checks by place slug, kept while the page is open. */
  probes: {} as Record<string, { at: number; results: ProbeResult[] } | undefined>,
  error: '',
});

let pollTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
/** Called when a build or batch finishes, so open pages reload what changed. */
export function onBuildsDone(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function loadPlaces(): Promise<void> {
  try {
    const r = await api.places();
    store.places = r.places;
    store.builderVersion = r.currentBuilderVersion;
    store.batch = r.batch;
    if (!store.build || store.build.status !== 'running') store.build = r.builds[0] ?? store.build;
    store.error = '';
    if (r.builds.length || r.batch?.status === 'running') poll();
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

export async function loadSources(): Promise<void> {
  store.sources = await api.sources();
}

export async function checkGame(): Promise<void> {
  const { up, builderUp } = await api.game().catch(() => ({ up: false, builderUp: false }));
  store.gameUp = up;
  store.builderUp = builderUp;
}

/** Polls the running build and batch until both stop, then reloads the list. */
export function poll(): void {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(() => { refresh().catch(console.error); }, 1200);
  async function refresh() {
    let running = false;
    try {
      if (store.build?.status === 'running') {
        store.build = await api.buildJob(store.build.id);
        running ||= store.build.status === 'running';
      }
      if (store.batch?.status === 'running') {
        store.batch = await api.batchStatus();
        running ||= store.batch?.status === 'running';
      }
    } catch {
      /* the server restarted: stop polling */
    }
    if (running) poll();
    else {
      await loadPlaces();
      listeners.forEach((fn) => fn());
    }
  }
}

export function startedBuild(job: BuildJob): void {
  store.build = job;
  poll();
}
export function startedBatch(job: BatchJob): void {
  store.batch = job;
  poll();
}

/** The track builder (apps/tools/race-track-builder): a track, or a place ready for a new one; panel=scenery opens at its race-only objects. */
export const builderUrl = (at: { track: string; panel?: 'scenery' } | { map: string; panel?: 'scenery' }) => `http://localhost:5180/?${new URLSearchParams(at)}`;

/** The game's 3D preview of a built place (apps/web, dev only). */
export const previewUrl = (slug: string) => `http://localhost:5173/?preview=${encodeURIComponent(slug)}`;
/**
 * A flight at the place: in the game as players get it (?place=, any build) once the places index
 * lists it (Online or in the app); a draft only in the dev preview, flying instead of the free camera.
 */
export const flyUrl = (slug: string, listed: boolean) =>
  (listed ? `http://localhost:5173/?place=${encodeURIComponent(slug)}` : `${previewUrl(slug)}&fly`);
