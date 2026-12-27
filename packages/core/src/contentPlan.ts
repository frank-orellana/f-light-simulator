// Pure release review. Inputs are the proposed catalogue (one revision per key), never
// the editor's draft directory. A caller must refuse a plan with any problems.
import type { BuildTarget, PlaceIndex } from './place.ts';
import { BUNDLE_BUDGET_BYTES, bundlePlan, isBuildTarget, placeBudgetMb } from './placeBundles.ts';

export type ContentKey = `${'place' | 'scenery' | 'race' | 'raceScenery' | 'asset'}:${string}`;
export interface ContentRef {
  key: ContentKey;
  version: number;
}
export interface ContentItem extends ContentRef {
  bytes: number;
  shippable: boolean;
  bundleIn: readonly BuildTarget[];
  requires: readonly ContentRef[];
}

export function placeItems(index: PlaceIndex): ContentItem[] {
  return index.places.map(p => ({
    key: `place:${p.slug}`, version: p.version, bytes: p.bytes,
    shippable: p.shippable, bundleIn: p.bundleIn, requires: [],
  }));
}

/** Resolve dependencies before their consumers. Also used for an on-demand download.
 * Installed revisions are still validated and traversed. Only exact matches save bytes. */
export function resolveContent(items: readonly ContentItem[], roots: readonly ContentRef[],
  installed: readonly ContentRef[] = []) {
  const problems = new Set<string>();
  const byKey = new Map<ContentKey, ContentItem>();
  const cached = new Map(installed.map(r => [r.key, r.version]));
  for (const item of items) {
    if (byKey.has(item.key)) problems.add(item.key + ': duplicate entry');
    byKey.set(item.key, item);
    if (!Number.isSafeInteger(item.version) || item.version < 1) problems.add(item.key + ': invalid revision');
    if (!Number.isSafeInteger(item.bytes) || item.bytes < 0) problems.add(item.key + ': invalid size');
    if (!Array.isArray(item.bundleIn) || !item.bundleIn.every(isBuildTarget)
      || new Set(item.bundleIn).size !== item.bundleIn.length) problems.add(item.key + ': invalid targets');
    if (item.bundleIn?.length && !item.shippable) problems.add(item.key + ': cannot bundle');
  }
  const visiting = new Set<ContentKey>();
  const done = new Set<ContentKey>();
  const ordered: ContentItem[] = [];
  function visit(ref: ContentRef, parent?: ContentKey) {
    const item = byKey.get(ref.key);
    const edge = (parent ? parent + ' -> ' : '') + ref.key;
    if (!item) return void problems.add(edge + ': missing');
    if (ref.version !== item.version) problems.add(edge + ': needs v' + ref.version + ', found v' + item.version);
    if (!item.shippable) problems.add(edge + ': distribution blocked');
    if (visiting.has(item.key)) return void problems.add(edge + ': cycle');
    if (done.has(item.key)) return;
    visiting.add(item.key);
    for (const dep of item.requires) visit(dep, item.key);
    visiting.delete(item.key);
    done.add(item.key);
    ordered.push(item);
  }
  for (const root of roots) visit(root);
  const needed = ordered.filter(item => cached.get(item.key) !== item.version);
  const bytes = needed.reduce((total, item) => total + item.bytes, 0);
  if (!Number.isSafeInteger(bytes)) problems.add('invalid total size');
  return { ordered, needed, bytes, problems: [...problems] };
}

/** Geodata's target marks are explicit roots. A bundled race may pull in an otherwise
 * downloadable place. Report these additions for review without mutating place settings. */
export function contentBundlePlan(index: PlaceIndex, extra: readonly ContentItem[],
  target: BuildTarget, budget = BUNDLE_BUDGET_BYTES[target]) {
  const geography = bundlePlan(index, target, 0);
  const items = [...placeItems(index), ...extra];
  const roots = items.filter(item => Array.isArray(item.bundleIn) && item.bundleIn.includes(target));
  const plan = resolveContent(items, roots);
  const problems = [...geography.problems, ...plan.problems];
  if (budget > 0 && plan.bytes > budget) problems.push(target + ': over budget by ' + (plan.bytes - budget) + ' bytes');
  if (budget > 0) {
    const most = placeBudgetMb(target), MB = 1024 * 1024;
    for (const { key, bytes } of plan.ordered) {
      if (key.startsWith('place:') && bytes > most * MB) problems.push(`${key}: ${(bytes / MB).toFixed(1)} MB, over the ${most} MB a place may take in the ${target} build`);
    }
  }
  const inferred = plan.ordered.filter(item => !roots.includes(item));
  return { target, budget, ...plan, inferred, problems };
}
