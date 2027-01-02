// Build only from promoted source files. Never enumerate a working library here.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { BUILD_TARGETS, type BuildTarget, type PlaceIndex } from '../../packages/core/src/place.ts';
import { AIRCRAFT } from '../../packages/core/src/aircraft.ts';
import { needsGlb, parseModel } from '../../packages/core/src/model/model.ts';
import { addModels, catalogueProblems, findModel, parseMapObjects, PROPS, type MapObjects, type PropKind } from '../../packages/core/src/props.ts';
import { parseTrack } from '../../packages/core/src/race/track.ts';
import { contentBundlePlan, type ContentItem } from '../../packages/core/src/contentPlan.ts';
import { payloadPath, type CoursePayload, type Delivery, type ModelPayload, type Payload } from '../../packages/core/src/delivery.ts';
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

const itemOf = (json: unknown) => {
  const source = JSON.stringify(json), digest = createHash('sha256').update(source).digest('hex');
  return { source, digest, bytes: Buffer.byteLength(source), version: parseInt(digest.slice(0, 12), 16) + 1 };
};

/** The models' files as this program last read them: releasing a map reads them all, and hardly any has changed since the last time. */
const modelsRead = new Map<string, { text: string; json: unknown; model: ReturnType<typeof parseModel> }>();
/** The catalogue in which nothing was wrong the last time: measuring all its models takes longer than reading them. */
let soundProps: readonly PropKind[] = [];
function readModel(path: string, id: string): unknown {
  const text = readFileSync(path, 'utf8'), before = modelsRead.get(id);
  if (before?.text === text && findModel(id) === before.model) return before.json;
  const json: unknown = JSON.parse(text), model = parseModel(json);
  addModels([model]);
  modelsRead.set(id, { text, json, model });
  return json;
}

/**
 * What is released, with the models it uses: each one an asset its scenery and races require, so a
 * build carries the models of its own maps and no others. everyModel adds the rest, for a
 * development server: a course being tried can place any.
 */
export function releasedContent(root: string, index: PlaceIndex, marks = readTargets(root), everyModel = false) {
  const data = join(root, 'packages/core/src/data');
  const payloads: Payload[] = [];
  const files = new Map<string, string>();
  const models = new Map<string, unknown>();
  for (const file of readdirSync(join(data, 'models')).sort()) {
    const id = file.slice(0, -5);
    models.set(id, readModel(join(data, 'models', file), id));
  }
  function model(id: string): ModelPayload {
    const key = `asset:${id}` as const, listed = payloads.find((p): p is ModelPayload => p.key === key);
    if (listed) return listed;
    // Its licence is checked with the catalogue's, above.
    const { source, ...item } = itemOf(models.get(id));
    const payload: ModelPayload = { key, ...item, shippable: true, bundleIn: [], requires: [] };
    files.set(payloadPath(payload), source);
    payloads.push(payload);
    return payload;
  }
  if (PROPS.length !== soundProps.length || PROPS.some((prop, i) => prop !== soundProps[i])) {
    const issues = catalogueProblems();
    if (issues.length) throw new Error(issues.join('\n'));
    soundProps = [...PROPS];
  }
  const town: ContentItem = { key: 'place:town', version: 1, shippable: true, bytes: 0, bundleIn: BUILD_TARGETS, requires: [] };
  function add(key: CoursePayload['key'], map: string, json: unknown, objects: MapObjects['objects']) {
    const { source, ...item } = itemOf(json);
    const place = index.places.find(p => p.slug === map);
    if (!place && map !== 'town') throw new Error(key + ': missing place ' + map);
    const layer = payloads.find(p => p.key === 'scenery:' + map);
    const uses = [...new Set(objects.map((o) => o.kind))].sort().map(model);
    const payload: CoursePayload = {
      key, map, ...item,
      shippable: place ? place.shippable : true, bundleIn: marks[key] ?? place?.bundleIn ?? BUILD_TARGETS,
      requires: [{ key: `place:${map}`, version: place?.version ?? town.version },
        ...(layer ? [{ key: layer.key, version: layer.version }] : []),
        ...uses.map(({ key: asset, version }) => ({ key: asset, version }))],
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
    add(`scenery:${id}`, id, layer, layer.objects);
  }
  const tracks = join(data, 'tracks');
  // Follow the source registry order, including newly promoted courses.
  const registry = readFileSync(join(root, 'packages/core/src/race/tracks.ts'), 'utf8');
  const registered = new Set<string>();
  for (const match of registry.matchAll(/from '\.\.\/data\/tracks\/([a-z0-9-]+)\.json'/g)) {
    const track = parseTrack(JSON.parse(readFileSync(join(tracks, match[1] + '.json'), 'utf8')));
    if (track.id !== match[1]) throw new Error('Wrong race: ' + match[1]);
    registered.add(track.id + '.json');
    add(`race:${track.id}`, track.map, track, track.scenery?.objects ?? []);
  }
  for (const file of readdirSync(tracks)) {
    if (file.endsWith('.json') && !registered.has(file)) throw new Error('Unregistered course: ' + file);
  }
  if (!registered.size) throw new Error('Empty race registry');
  if (everyModel) for (const id of models.keys()) model(id);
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

export function readSource(root: string, everyModel = false) {
  const index = JSON.parse(readFileSync(join(root, 'apps/web/public/places/index.json'), 'utf8')) as PlaceIndex;
  const source = releasedContent(root, index, readTargets(root), everyModel);
  return { source, index };
}

/**
 * The glTF files under a build's models/ that nothing released uses: aircraft the game does not
 * offer, and props with pieces from outside or pictures that are on no map. Others have no such file.
 */
export function unusedModelFiles(dist: string, source: ReturnType<typeof releasedContent>): string[] {
  const used = new Set([
    ...AIRCRAFT.map((a) => a.flight?.look.model),
    ...source.payloads.filter((p) => p.key.startsWith('asset:')).map((p) => p.key.slice('asset:'.length))
      .filter((id) => needsGlb(findModel(id)!)).map((id) => 'props/' + id),
  ]);
  return ['', 'aircraft/', 'props/'].flatMap((folder) => {
    const path = join(dist, 'models', folder);
    return existsSync(path) ? readdirSync(path).filter((f) => /\.(glb|png)$/.test(f)).map((f) => folder + f) : [];
  }).filter((file) => !used.has(file.replace(/(-low|-medium|-ultra|-thumb)?\.\w+$/, ''))).map((file) => join(dist, 'models', file));
}

/** Start with a clean build output. Only selected data goes into the build. */
export function writeContent(dist: string, source: ReturnType<typeof releasedContent>, delivery: Delivery) {
  mkdirSync(join(dist, 'content'), { recursive: true });
  for (const file of delivery.files) {
    if (!file.bundled) continue;
    const path = payloadPath(file);
    writeFileSync(join(dist, path), source.files.get(path)!);
  }
  for (const file of unusedModelFiles(dist, source)) rmSync(file);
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
