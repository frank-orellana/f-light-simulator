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
