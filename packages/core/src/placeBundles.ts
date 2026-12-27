// Which places each build packs (DECISIONS.md, Maps and content, "Places bundled per build"):
// a place's `bundleIn` names the build targets whose package includes it. Packaging reads the
// bundled places/index.json, keeps only the target's places and checks them against the
// target's budget; a place left out stays downloadable from the remote index.
import { BUILD_TARGETS, INDEX_SCHEMA, type BuildTarget, type PlaceIndex, type PlaceIndexEntry } from './place.ts';

const MB = 1024 * 1024;

/**
 * How much of each package its bundled places may use, bytes. First guesses, well inside
 * the store limits, to settle with the store size checks (todo/platforms.md, Shared release
 * checks). The web build's places are cached by the browser, so it keeps few.
 */
export const BUNDLE_BUDGET_BYTES: Record<BuildTarget, number> = {
  web: 50 * MB,
  android: 150 * MB,
  ios: 150 * MB,
  quest: 500 * MB,
  desktop: 500 * MB,
  steam: 1024 * MB,
};

/** The targets played on phones, tablets and the headset, or in a browser: a place they bundle stays small. */
export const SMALL_PLACE_TARGETS: readonly BuildTarget[] = ['web', 'android', 'ios', 'quest'];

/**
 * How much one place may take, MiB as `pnpm places:bundle` counts them (todo/geodata.md, settled
 * 2026-12-27 on Frank's idea of 2026-12-23): 15 for a place any web, Android, iOS or Quest build
 * bundles; up to 40 for one only the desktop or Steam builds bundle, for sharper imagery.
 */
export const PLACE_BUDGET_MB = { small: 15, large: 40 } as const;

/** The most a place with these bundleIn marks may take, MiB. */
export const placeBudgetMb = (bundleIn: readonly BuildTarget[]): number =>
  bundleIn.some((t) => SMALL_PLACE_TARGETS.includes(t)) ? PLACE_BUDGET_MB.small : PLACE_BUDGET_MB.large;

export const isBuildTarget = (t: unknown): t is BuildTarget =>
  typeof t === 'string' && (BUILD_TARGETS as readonly string[]).includes(t);

/** A place's folder under places/, from its index path ('kowd/place.json' → 'kowd'). */
export function placeFolder(entry: Pick<PlaceIndexEntry, 'path' | 'slug'>): string {
  const m = /^([a-z0-9][a-z0-9-]*)\/place\.json$/.exec(entry.path);
  if (!m) throw new Error(`${entry.slug}: index path ${entry.path} is not <folder>/place.json`);
  return m[1];
}

/** What one target's package carries: its places, their size, and what stops the build. */
export interface BundlePlan {
  target: BuildTarget;
  places: PlaceIndexEntry[];
  /** Places in the index the target leaves out: their folders are removed from its package. */
  left: PlaceIndexEntry[];
  bytes: number;
  budget: number;
  /** In plain words; empty when the package may be built. */
  problems: string[];
}

/** Problems with an index's bundleIn marks, whatever the target. */
export function bundleMarkProblems(index: PlaceIndex): string[] {
  const problems: string[] = [];
  if (index.schema !== INDEX_SCHEMA) problems.push(`index schema ${index.schema}, expected ${INDEX_SCHEMA}`);
  for (const p of index.places) {
    if (!Array.isArray(p.bundleIn)) {
      problems.push(`${p.slug}: no bundleIn list`);
      continue;
    }
    for (const t of p.bundleIn) if (!isBuildTarget(t)) problems.push(`${p.slug}: no build target ${String(t)}`);
    if (new Set(p.bundleIn).size !== p.bundleIn.length) problems.push(`${p.slug}: a build target listed twice`);
    if (p.bundleIn.length && !p.shippable) problems.push(`${p.slug}: not shippable, so no build may bundle it`);
  }
  return problems;
}

/** The places a target's package carries and whether they fit its budget, and each its own (budget 0: no limit, either). */
export function bundlePlan(index: PlaceIndex, target: BuildTarget, budget = BUNDLE_BUDGET_BYTES[target]): BundlePlan {
  if (!isBuildTarget(target)) throw new Error(`no build target ${String(target)}`);
  const problems = bundleMarkProblems(index);
  const places = index.places.filter((p) => Array.isArray(p.bundleIn) && p.bundleIn.includes(target));
  const left = index.places.filter((p) => !places.includes(p));
  const folders = new Set<string>();
  for (const p of index.places) {
    if (!Number.isSafeInteger(p.bytes) || p.bytes < 0) problems.push(p.slug + ': invalid size in bytes');
    try {
      const folder = placeFolder(p);
      if (folders.has(folder)) problems.push(folder + ': place folder listed twice');
      folders.add(folder);
    } catch (e) {
      problems.push((e as Error).message);
    }
  }
  const bytes = places.reduce((n, p) => n + p.bytes, 0);
  if (budget > 0) {
    for (const p of places) {
      const most = placeBudgetMb(p.bundleIn);
      if (p.bytes > most * MB) problems.push(`${p.slug}: ${(p.bytes / MB).toFixed(1)} MB, over the ${most} MB a place it is bundled with may take`);
    }
  }
  if (budget > 0 && bytes > budget) {
    problems.push(`${target}: places take ${(bytes / MB).toFixed(1)} MB, over its ${(budget / MB).toFixed(0)} MB budget`);
  }
  return { target, places, left, bytes, budget, problems };
}

/** The places/index.json a target's package ships: only the places it bundles. */
export function bundledIndex(index: PlaceIndex, target: BuildTarget): PlaceIndex {
  return { ...index, places: bundlePlan(index, target).places };
}
