// Build only from promoted source files. Never enumerate a working library here.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { BUILD_TARGETS, type BuildTarget, type PlaceIndex } from '../../packages/core/src/place.ts';
import { catalogueProblems, parseMapObjects } from '../../packages/core/src/props.ts';
import { parseTrack } from '../../packages/core/src/race/track.ts';
import { contentBundlePlan, type ContentItem } from '../../packages/core/src/contentPlan.ts';
import { payloadPath, type Payload, type Delivery } from '../../packages/core/src/delivery.ts';
import { isBuildTarget } from '../../packages/core/src/placeBundles.ts';

export type Targets = Record<string, BuildTarget[]>;
export function readTargets(root: string): Targets {
  const value = JSON.parse(readFileSync(join(root, 'content/targets.json'), 'utf8'));
  for (const [key, targets] of Object.entries(value)) {
    if (!/^(race|scenery):[a-z0-9_-]+$/.test(key) || !Array.isArray(targets) ||
      !targets.every(isBuildTarget) || new Set(targets).size !== targets.length) throw new Error('Invalid targets for ' + key);
  }
  return value;
}

export function releasedContent(root: string, index: PlaceIndex, marks = readTargets(root)) {
  const data = join(root, 'packages/core/src/data');
  const payloads: Payload[] = [];
  const files = new Map<string, string>();
  const issues = catalogueProblems();
  if (issues.length) throw new Error(issues.join('\n'));
  const town: ContentItem = { key: 'place:town', version: 1, shippable: true, bytes: 0, bundleIn: BUILD_TARGETS, requires: [] };
  function add(key: Payload['key'], map: string, json: unknown) {
    const source = JSON.stringify(json);
    const digest = createHash('sha256').update(source).digest('hex');
    const place = index.places.find(p => p.slug === map);
    if (!place && map !== 'town') throw new Error(key + ': missing place ' + map);
    const layer = payloads.find(p => p.key === 'scenery:' + map);
    const payload: Payload = {
      key, map, digest, bytes: Buffer.byteLength(source), version: parseInt(digest.slice(0, 12), 16) + 1,
      shippable: place ? place.shippable : true, bundleIn: marks[key] ?? place?.bundleIn ?? BUILD_TARGETS,
      requires: [{ key: `place:${map}`, version: place?.version ?? town.version },
        ...(layer ? [{ key: layer.key, version: layer.version }] : [])],
    };
    if (!payload.shippable) throw new Error(key + ': unshippable base');
    files.set(payloadPath(payload), source);
    payloads.push(payload);
  }
  for (const id of readdirSync(join(data, 'maps')).sort()) {
    const path = join(data, 'maps', id, 'objects.json');
    if (!existsSync(path)) continue;
    const layer = parseMapObjects(JSON.parse(readFileSync(path, 'utf8')));
    if (layer.map !== id) throw new Error('Wrong map: ' + id);
    add(`scenery:${id}`, id, layer);
  }
  const tracks = join(data, 'tracks');
  // Follow the source registry order, including newly promoted courses.
  const registry = readFileSync(join(root, 'packages/core/src/race/tracks.ts'), 'utf8');
  const registered = new Set<string>();
  for (const match of registry.matchAll(/from '\.\.\/data\/tracks\/([a-z0-9-]+)\.json'/g)) {
    const track = parseTrack(JSON.parse(readFileSync(join(tracks, match[1] + '.json'), 'utf8')));
    if (track.id !== match[1]) throw new Error('Wrong race: ' + match[1]);
    registered.add(track.id + '.json');
    add(`race:${track.id}`, track.map, track);
  }
  for (const file of readdirSync(tracks)) {
    if (file.endsWith('.json') && !registered.has(file)) throw new Error('Unregistered course: ' + file);
  }
  if (!registered.size) throw new Error('Empty race registry');
  return { files, payloads, town };
}

export function deliveryPlan(index: PlaceIndex, source: ReturnType<typeof releasedContent>, target: Delivery['target']) {
  const plan = contentBundlePlan(index, [source.town, ...source.payloads], target === 'dev' ? 'web' : target);
  if (plan.problems.length) throw new Error(plan.problems.join('\n'));
  const selected = new Set(plan.ordered.map(i => i.key));
  const delivery: Delivery = { schema: 1, target, files: source.payloads.map(p => ({
    ...p, bundled: target === 'dev' || selected.has(p.key),
  })) };
  return { plan, delivery, selected };
}

export function readSource(root: string) {
  const index = JSON.parse(readFileSync(join(root, 'apps/web/public/places/index.json'), 'utf8')) as PlaceIndex;
  const source = releasedContent(root, index);
  return { source, index };
}

/** Start with a clean build output. Only selected data goes into the build. */
export function writeContent(dist: string, source: ReturnType<typeof releasedContent>, delivery: Delivery) {
  mkdirSync(join(dist, 'content'), { recursive: true });
  for (const file of delivery.files) {
    if (!file.bundled) continue;
    const path = payloadPath(file);
    writeFileSync(join(dist, path), source.files.get(path)!);
  }
  writeFileSync(join(dist, 'content/index.json'), JSON.stringify(delivery, null, 2) + '\n');
}

export function targetRevision(source: ReturnType<typeof releasedContent>, index: PlaceIndex) {
  return createHash('sha256').update(JSON.stringify([source.payloads, index.places])).digest('hex');
}

/** Apply only against the reviewed set of released files and place dependencies. */
export function setTargets(root: string, key: string, targets: BuildTarget[], revision: string) {
  const { index, source } = readSource(root);
  if (targetRevision(source, index) !== revision) throw new Error('conflict');
  if (!source.payloads.some(item => item.key === key) || !Array.isArray(targets)
    || !targets.every(isBuildTarget) || new Set(targets).size !== targets.length) throw new Error('targets');
  const updated = { ...readTargets(root), [key]: BUILD_TARGETS.filter(t => targets.includes(t)) };
  const proposal = releasedContent(root, index, updated);
  for (const target of BUILD_TARGETS) deliveryPlan(index, proposal, target);
  const file = join(root, 'content/targets.json');
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(updated, null, 2) + '\n');
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}
