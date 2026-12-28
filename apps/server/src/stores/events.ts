import type { TelemetryBatch, TelemetryEvent } from '@f-light/core/telemetry';

export interface PerformanceSample { version: string; event: Extract<TelemetryEvent, { type: 'performance' }> }
export const PERFORMANCE_WINDOW = 500;

/** FPS is time-weighted. Costs are per frame, excluding unmeasured GPU time. */
export function viewReport(samples: PerformanceSample[]) {
  const groups = new Map<string, {
    labels: (string | number | null)[]; seconds: number; frames: number; cpu: number;
    gpu: number; gpuFrames: number; draws: number; triangles: number;
  }>();
  for (const { version, event: e } of samples) {
    for (const [view, cost] of Object.entries(e.views ?? {})) {
      if (!(cost.seconds > 0)) continue;
      const labels = [e.browser ?? null, e.cores ?? null, e.memory ?? null, e.gpu ?? null, e.preset, version, view];
      const key = JSON.stringify(labels);
      const group = groups.get(key) ?? { labels, seconds: 0, frames: 0, cpu: 0, gpu: 0, gpuFrames: 0, draws: 0, triangles: 0 };
      const frames = cost.seconds * cost.fps;
      group.seconds += cost.seconds;
      group.frames += frames;
      group.cpu += frames * cost.cpu;
      group.draws += frames * cost.draws;
      group.triangles += frames * cost.triangles;
      if (cost.gpu !== undefined) {
        group.gpu += frames * cost.gpu;
        group.gpuFrames += frames;
      }
      groups.set(key, group);
    }
  }
  const mean = (sum: number, weight: number) => weight ? Math.round(100 * sum / weight) / 100 : null;
  return [...groups.values()].sort((a, b) => b.seconds - a.seconds).map((g) => [
    ...g.labels, Math.round(g.seconds), mean(g.frames, g.seconds), mean(g.cpu, g.frames),
    mean(g.gpu, g.gpuFrames), mean(g.draws, g.frames), mean(g.triangles, g.frames),
  ]);
}

/** Events of one type the server did not know, counted (skipped_events). */
export interface SkippedType {
  type: string;
  count: number;
  firstAt: number;
  lastAt: number;
  appVersion: string;
}

/** At most this many skipped types are kept, so clients cannot fill the table. */
export const MAX_SKIPPED_TYPES = 100;

/** A setup players saved for a controller (controller_saved), with how many installs did. */
export interface SavedSetup {
  id?: string; browser?: string; standard?: boolean; axes?: number; buttons?: number;
  controllerType: string; layout?: unknown; installs: number;
  /** What players called the controller, and when this setup was last saved (ms). */
  names: string[]; lastAt: number;
}

/** A controller players connected (controller_seen and controller_saved), by model key. */
export interface SeenController {
  key: string;
  installs: number;
  lastAt: number;
  ids: string[];
  detectedType: string | null;
  saved: SavedSetup[];
}

/** At most this many controller keys, and setups per key, are listed. */
export const MAX_SEEN = { keys: 200, setups: 20 };

/** Groups saved setups under the keys they belong to, most installs first. */
export function joinSeen(seen: Omit<SeenController, 'saved'>[], saved: (SavedSetup & { key: string })[]): SeenController[] {
  const out = new Map(seen.map((s) => [s.key, { ...s, saved: [] as SavedSetup[] }]));
  for (const { key, ...setup } of saved) {
    let row = out.get(key);
    if (!row) out.set(key, row = { key, installs: setup.installs, lastAt: setup.lastAt, ids: setup.id ? [setup.id] : [], detectedType: null, saved: [] });
    if (row.saved.length < MAX_SEEN.setups) row.saved.push(setup);
  }
  return [...out.values()].sort((a, b) => b.installs - a.installs).slice(0, MAX_SEEN.keys);
}

/** At most `events` from one install since `since` (ms). */
export interface EventCap { since: number; events: number }

/** Telemetry events and error reports. */
export interface EventStore {
  recentPerformance(): Promise<PerformanceSample[]>;
  flightCounts(): Promise<{ aircraft: string; assist: string | null; total: number }[]>;
  errorCounts(): Promise<{ code: string; version: string; total: number }[]>;
  /**
   * Stores a validated batch; error reports and other events may go to separate tables. With a
   * cap, it stores nothing and answers false when the install's events since `cap.since`, this
   * batch's included, would pass `cap.events`: counted and stored at once, so batches sent at the
   * same moment cannot pass it together.
   */
  insert(batch: TelemetryBatch, receivedAt: number, cap?: EventCap): Promise<boolean>;
  /** Events stored for this install since the given time (ms), for rate limiting. */
  countSince(installId: string, since: number): Promise<number>;
  /** Deletes everything received before the given time (ms); returns how many rows went. */
  deleteOlderThan(before: number): Promise<number>;
  /** Adds to the counts of events skipped as of unknown types (validateBatch's skipped). */
  countSkipped(skipped: Record<string, number>, appVersion: string, receivedAt: number): Promise<void>;
  /** The skipped types, most often first. */
  skipped(): Promise<SkippedType[]>;
  /** Controllers players connected, by model key, with the setups they saved (anonymous:
   *  only counts of installs, never which ones). */
  controllers(): Promise<SeenController[]>;
}

/** In-memory store for tests and quick experiments. */
export function memoryEventStore() {
  const rows: { receivedAt: number; installId: string; batch: TelemetryBatch }[] = [];
  const skipped = new Map<string, SkippedType>();
  const count = (installId: string, since: number) => rows.filter((r) => r.installId === installId && r.receivedAt >= since)
    .reduce((n, r) => n + r.batch.events.length, 0);
  const store: EventStore & { rows: typeof rows } = {
    rows,
    async recentPerformance() {
      const samples: PerformanceSample[] = [];
      for (const { batch } of rows) for (const event of batch.events) {
        if (event.type === 'performance') samples.push({ version: batch.appVersion, event });
      }
      return samples.reverse().slice(0, PERFORMANCE_WINDOW);
    },
    async flightCounts() {
      const counts = new Map<string, { aircraft: string; assist: string | null; total: number }>();
      for (const { batch } of rows) for (const e of batch.events) if (e.type === 'session_start') {
        const key = JSON.stringify([e.aircraft, e.assist]);
        const group = counts.get(key) ?? { aircraft: e.aircraft, assist: e.assist ?? null, total: 0 };
        group.total++;
        counts.set(key, group);
      }
      return [...counts.values()].sort((a, b) => b.total - a.total || a.aircraft.localeCompare(b.aircraft)
        || (a.assist ?? '').localeCompare(b.assist ?? '')).slice(0, 200);
    },
    async errorCounts() {
      const counts = new Map<string, { code: string; version: string; total: number }>();
      for (const { batch } of rows) for (const e of batch.events) if (e.type === 'error') {
        const key = JSON.stringify([e.code, batch.appVersion]);
        const group = counts.get(key) ?? { code: e.code, version: batch.appVersion, total: 0 };
        group.total++;
        counts.set(key, group);
      }
      return [...counts.values()].sort((a, b) => b.total - a.total || a.code.localeCompare(b.code)
        || a.version.localeCompare(b.version)).slice(0, 200);
    },
    async countSkipped(counts, appVersion, at) {
      for (const [type, n] of Object.entries(counts)) {
        const row = skipped.get(type);
        if (row) Object.assign(row, { count: row.count + n, lastAt: at, appVersion });
        else if (skipped.size < MAX_SKIPPED_TYPES) skipped.set(type, { type, count: n, firstAt: at, lastAt: at, appVersion });
      }
    },
    async skipped() { return [...skipped.values()].sort((a, b) => b.count - a.count); },
    async controllers() {
      const seen = new Map<string, { installs: Set<string>; lastAt: number; ids: Set<string>; detectedType: string | null }>();
      const saved = new Map<string, SavedSetup & { key: string; set: Set<string> }>();
      for (const r of rows) for (const e of r.batch.events) {
        if (e.type === 'controller_seen') {
          const s = seen.get(e.key) ?? { installs: new Set(), lastAt: 0, ids: new Set(), detectedType: null };
          s.installs.add(r.installId); s.ids.add(e.id); s.lastAt = Math.max(s.lastAt, r.receivedAt);
          s.detectedType = e.detectedType ?? s.detectedType;
          seen.set(e.key, s);
        } else if (e.type === 'controller_saved') {
          const setup = { id: e.id, browser: e.browser, standard: e.standard, axes: e.axes, buttons: e.buttons, controllerType: e.controllerType, layout: e.layout };
          const k = JSON.stringify([e.key, setup]);
          const s = saved.get(k) ?? { key: e.key, ...setup, installs: 0, names: [], lastAt: 0, set: new Set<string>() };
          s.set.add(r.installId); s.installs = s.set.size;
          s.lastAt = Math.max(s.lastAt, r.receivedAt);
          if (e.name && !s.names.includes(e.name)) s.names.push(e.name);
          saved.set(k, s);
        }
      }
      return joinSeen(
        [...seen].map(([key, s]) => ({ key, installs: s.installs.size, lastAt: s.lastAt, ids: [...s.ids], detectedType: s.detectedType })),
        [...saved.values()].sort((a, b) => b.installs - a.installs).map(({ set, ...s }) =>
          Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as unknown as SavedSetup & { key: string }),
      );
    },
    async insert(batch, receivedAt, cap) {
      // Counted and pushed with nothing awaited between: no other batch can come in.
      if (cap && count(batch.installId, cap.since) + batch.events.length > cap.events) return false;
      rows.push({ receivedAt, installId: batch.installId, batch });
      return true;
    },
    async countSince(installId, since) { return count(installId, since); },
    async deleteOlderThan(before) {
      const keep = rows.filter((r) => r.receivedAt >= before);
      const removed = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return removed;
    },
  };
  return store;
}
