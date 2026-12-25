// Changing the controller database one record at a time, the same way on the server and in
// the dev screen: put, remove (with what depends on it), import the seed, pick what shipped.
import {
  slug, validateDb, type BrowserMapping, type ChannelFact, type ControllerDb, type ControllerLayout, type ControllerModel, type KnownInput,
  type KnownIssue, type MappingFor, type ValidateOptions,
} from './db.ts';
import { coversWhen, isAnyBrowser, resolvedChannels, sameAsAnyBrowser, sameBrowsers } from './layouts.ts';

export const RECORD_KINDS = ['model', 'input', 'layout', 'mapping', 'issue'] as const;
export type RecordKind = typeof RECORD_KINDS[number];

/** The list in ControllerDb each kind lives in. */
export const LIST_OF = { model: 'models', input: 'inputs', layout: 'layouts', mapping: 'mappings', issue: 'issues' } as const;

export type RecordOf<K extends RecordKind> = K extends 'model' ? ControllerModel : K extends 'input' ? KnownInput
  : K extends 'layout' ? ControllerLayout : K extends 'mapping' ? BrowserMapping : KnownIssue;
export type AnyRecord = ControllerModel | KnownInput | ControllerLayout | BrowserMapping | KnownIssue;

/** One record and its kind, as the server stores it. */
export interface Entry { kind: RecordKind; value: AnyRecord }

const listOf = (db: ControllerDb, kind: RecordKind) => db[LIST_OF[kind]] as AnyRecord[];

/** The model a record belongs to (null for an issue), for the server's index. */
export function modelIdOf(db: ControllerDb, e: Entry): string | null {
  if (e.kind === 'model') return e.value.id;
  if (e.kind === 'input' || e.kind === 'layout') return (e.value as KnownInput | ControllerLayout).modelId;
  if (e.kind === 'mapping') return db.layouts.find((l) => l.id === (e.value as BrowserMapping).layoutId)?.modelId ?? null;
  return null;
}

/** The database with one record added or replaced, checked whole (references included). */
export function putRecord(db: ControllerDb, e: Entry, opts: ValidateOptions = {}) {
  const next: ControllerDb = { ...db, [LIST_OF[e.kind]]: [...listOf(db, e.kind).filter((r) => r.id !== e.value.id), e.value] };
  return validateDb(next, opts);
}

/** Removes a record and what hangs on it: a model's inputs, layouts and mappings; a
 *  layout's mappings; an input's channels. Issues lose the model from their list. */
export function removeRecord(db: ControllerDb, kind: RecordKind, id: string): { db: ControllerDb; removed: Entry[]; updated: Entry[] } {
  const removed: Entry[] = [];
  const updated: Entry[] = [];
  let next = { ...db };
  const drop = <K extends RecordKind>(k: K, keep: (r: RecordOf<K>) => boolean) => {
    const list = listOf(next, k) as RecordOf<K>[];
    for (const r of list) if (!keep(r)) removed.push({ kind: k, value: r });
    next = { ...next, [LIST_OF[k]]: list.filter(keep) };
  };
  if (kind === 'model') {
    const own = new Set(next.layouts.filter((l) => l.modelId === id).map((l) => l.id));
    drop('mapping', (m) => !own.has(m.layoutId));
    drop('layout', (l) => l.modelId !== id);
    drop('input', (i) => i.modelId !== id);
    next.issues = next.issues.map((i) => {
      if (!i.modelIds.includes(id)) return i;
      const changed = { ...i, modelIds: i.modelIds.filter((m) => m !== id) };
      updated.push({ kind: 'issue', value: changed });
      return changed;
    });
  } else if (kind === 'layout') {
    drop('mapping', (m) => m.layoutId !== id);
  } else if (kind === 'input') {
    next.mappings = next.mappings.map((m) => {
      if (!m.channels.some((c) => c.input === id) && !m.absent?.includes(id)) return m;
      const { absent, ...rest } = m;
      const left = absent?.filter((x) => x !== id) ?? [];
      const changed = { ...rest, channels: m.channels.filter((c) => c.input !== id), ...(left.length && { absent: left }) };
      updated.push({ kind: 'mapping', value: changed });
      return changed;
    });
  }
  drop(kind, (r) => r.id !== id);
  return { db: next, removed, updated };
}

/** Whether the seed may replace a stored record: only one the seed wrote, still guessed or
 *  looked up. Anything the owner edited, tested or shipped stays as it is. */
export const seedMayReplace = (r: AnyRecord) => r.editedBy === 'seed' && (r.status === 'guessed' || r.status === 'looked_up');

/** The seed's records for one controller: the model, its inputs and layouts, their mappings. */
export function seedOfModel(seed: ControllerDb, modelId: string): ControllerDb {
  const layouts = seed.layouts.filter((l) => l.modelId === modelId);
  const layoutIds = new Set(layouts.map((l) => l.id));
  return {
    models: seed.models.filter((m) => m.id === modelId),
    inputs: seed.inputs.filter((i) => i.modelId === modelId),
    layouts,
    mappings: seed.mappings.filter((m) => layoutIds.has(m.layoutId)),
    issues: [],
  };
}

/** Whether every mapping of a model in one database is there in the other, whatever controller it is
 *  on: a mapping for the same browsers and counts, of a layout with its usual name. */
function heldBy(db: ControllerDb, from: ControllerDb, modelId: string): boolean {
  const { layouts, mappings } = seedOfModel(from, modelId);
  return mappings.length > 0 && mappings.every((m) => {
    const name = layouts.find((l) => l.id === m.layoutId)!.names[0];
    return db.layouts.some((l) => name !== undefined && l.names.includes(name)
      && db.mappings.some((x) => x.layoutId === l.id && coversWhen(x.when, m.when)));
  });
}

/** The seed's models that were merged into another one here (merge.ts): gone, with every mapping of
 *  theirs on some other model. */
function mergedAway(current: ControllerDb, seed: ControllerDb): Set<string> {
  const out = new Set<string>();
  for (const m of seed.models) {
    if (current.models.some((x) => x.id === m.id)) continue;
    if (heldBy(current, seed, m.id)) out.add(m.id);
  }
  return out;
}

/** What a seed import writes: records that are new, or that the seed wrote and nobody since. A
 *  model merged into another is not brought back, nor a mapping for browsers the layout has one for. */
export function seedImport(current: ControllerDb, seed: ControllerDb): { db: ControllerDb; written: Entry[]; kept: number } {
  const written: Entry[] = [];
  let kept = 0;
  const next = { ...current } as ControllerDb;
  const merged = mergedAway(current, seed);
  for (const kind of RECORD_KINDS) {
    const list = [...listOf(next, kind)];
    for (const r of listOf(seed, kind)) {
      if (kind !== 'issue' && merged.has(modelIdOf(seed, { kind, value: r }) ?? '')) { kept++; continue; }
      const i = list.findIndex((x) => x.id === r.id);
      if (i < 0 && kind === 'mapping' && (list as BrowserMapping[]).some((m) => m.layoutId === (r as BrowserMapping).layoutId && sameBrowsers(m.when, (r as BrowserMapping).when))) { kept++; continue; }
      if (i >= 0 && !seedMayReplace(list[i])) { kept++; continue; }
      const value = { ...r, editedBy: 'seed' as const };
      if (kind === 'issue' && (value as KnownIssue).modelIds.some((m) => merged.has(m))) {
        if (i >= 0) { kept++; continue; } // it names the model merged into
        (value as KnownIssue).modelIds = (value as KnownIssue).modelIds.filter((m) => !merged.has(m));
      }
      if (i >= 0) list[i] = value; else list.push(value);
      written.push({ kind, value });
    }
    (next as unknown as Record<string, AnyRecord[]>)[LIST_OF[kind]] = list;
  }
  return { db: next, written, kept };
}

/**
 * What the game gets: shipped mappings with their layouts, models and inputs, and shipped
 * issues. Facts inside that were never confirmed keep their own status, so the game can still
 * tell a guessed channel from a tested one.
 */
export function shippedDb(db: ControllerDb): ControllerDb {
  const mappings = db.mappings.filter((m) => m.status === 'shipped');
  const layoutIds = new Set(mappings.map((m) => m.layoutId));
  const layouts = db.layouts.filter((l) => layoutIds.has(l.id));
  const modelIds = new Set(layouts.map((l) => l.modelId));
  const models = db.models.filter((m) => modelIds.has(m.id)).map(({ image, ...m }) => m);
  // An issue for every controller stays, and one for Gamepad id keys; one only for models
  // that did not ship goes.
  const issues = db.issues.filter((i) => i.status === 'shipped').flatMap((i) => {
    if (!i.modelIds.length) return [i];
    const ids = i.modelIds.filter((m) => modelIds.has(m));
    return ids.length || i.keys?.length ? [{ ...i, modelIds: ids }] : [];
  });
  return { models, inputs: db.inputs.filter((i) => modelIds.has(i.modelId)), layouts, mappings, issues };
}

/** A new record's id: the name as a slug and a short random part, so two people adding the
 *  same controller never collide when their databases are merged. */
export function newId(base: string, random: () => number = Math.random): string {
  const tail = Array.from({ length: 6 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)]).join('');
  return `${slug(base)}-${tail}`;
}

/**
 * Maps an input to a channel in one mapping: the input's own model properties are untouched.
 * One input per channel (a hat's two ways may share it); the input keeps one channel per way,
 * so mapping it again moves it. Returns the mapping's new channels and who lost the channel.
 */
export function mapChannel(channels: readonly ChannelFact[], fact: ChannelFact): { channels: ChannelFact[]; replaced: string[] } {
  const way = fact.hat ?? '';
  const loses = (c: ChannelFact) => c.channel === fact.channel && c.input !== fact.input && !(c.hat && fact.hat && c.hat !== fact.hat);
  const replaced = [...new Set(channels.filter(loses).map((c) => c.input))];
  const kept = channels.filter((c) => !loses(c) && !(c.input === fact.input && (c.hat ?? '') === way));
  return { channels: [...kept, fact], replaced };
}

/** The mapping with one input on a channel, as its own fact; an input it called absent is there after
 *  all. A hat's other way comes along from the default, which gives an input whole or not at all. */
export function mapInto(db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping, fact: ChannelFact): BrowserMapping {
  const ofInput = (channels: readonly ChannelFact[]) => channels.filter((c) => c.input === fact.input);
  const own = ofInput(mapping.channels);
  const others = own.length || !fact.hat ? [] : ofInput(resolvedChannels(db, mapping)).filter((c) => c.hat && c.hat !== fact.hat);
  const absent = mapping.absent?.filter((id) => id !== fact.input);
  return { ...mapping, channels: mapChannel([...mapping.channels, ...others], fact).channels, absent: absent?.length ? absent : undefined };
}

/** The mapping without the facts that only say again what the mapping for any browser says. */
export const withoutRepeats = (db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping): BrowserMapping =>
  ({ ...mapping, channels: mapping.channels.filter((c) => !sameAsAnyBrowser(db, mapping, c.input)) });

/**
 * What to write, in order, and then remove, for a mapping to become its layout's one for any browser.
 * It keeps all it reads. The layout's other mappings read as they did: what they took from the default
 * until now becomes their own where the new one says something else.
 */
export function asAnyBrowser(db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping): { put: BrowserMapping[]; remove: string[] } {
  if (isAnyBrowser(mapping.when)) return { put: [], remove: [] };
  const { standard, axes, buttons, platform } = mapping.when;
  // WebXR reads its remotes its own way; the other platforms show what a web page does.
  const when: MappingFor = { ...(platform === 'webxr' && { platform }), ...(standard !== undefined && { standard }), ...(axes !== undefined && { axes }), ...(buttons !== undefined && { buttons }) };
  const next: BrowserMapping = { ...mapping, when, channels: resolvedChannels(db, mapping), absent: undefined };
  const was = db.mappings.filter((m) => m.layoutId === mapping.layoutId && m.id !== mapping.id);
  const gone = was.filter((m) => sameBrowsers(m.when, when));
  const now = { mappings: [...was.filter((m) => !gone.includes(m)), next] };
  const put = was.filter((m) => !gone.includes(m)).flatMap((m): BrowserMapping[] => {
    const own = new Set(m.channels.map((c) => c.input));
    const reads = resolvedChannels(db, m);
    const whole = { ...m, channels: reads };
    const kept = reads.filter((c) => own.has(c.input) || !sameAsAnyBrowser(now, whole, c.input));
    return kept.length > m.channels.length ? [{ ...m, channels: kept }] : [];
  });
  return { put: [...put, next], remove: gone.map((m) => m.id) };
}

/** first, with the models of second that it does not have (their inputs, layouts, mappings
 *  and issues): a local server's shipped controllers over the ones built into the game. A model
 *  whose mappings first has on another one (merged into it there) is left out. */
export function withModelsOf(first: ControllerDb, second: ControllerDb): ControllerDb {
  const had = new Set(first.models.map((m) => m.id));
  const added = second.models.filter((m) => !had.has(m.id) && !heldBy(first, second, m.id));
  const ids = new Set(added.map((m) => m.id));
  const layouts = second.layouts.filter((l) => ids.has(l.modelId));
  const layoutIds = new Set(layouts.map((l) => l.id));
  const issueIds = new Set(first.issues.map((i) => i.id));
  return {
    models: [...first.models, ...added],
    inputs: [...first.inputs, ...second.inputs.filter((i) => ids.has(i.modelId))],
    layouts: [...first.layouts, ...layouts],
    mappings: [...first.mappings, ...second.mappings.filter((m) => layoutIds.has(m.layoutId))],
    issues: [...first.issues, ...second.issues.filter((i) => !issueIds.has(i.id) && i.modelIds.some((m) => ids.has(m)))],
  };
}

/** The game's built-in controllers with one of them as it is shipped now (shipped: shippedDb of the
 *  manager's data): replaced, added, or taken out when none of its mappings is shipped any more. The
 *  others stay as they are, but for one whose mappings were merged into this. Its shipped issues come
 *  along, and those about no controller in particular, which have no other way in. */
export function withShippedModel(game: ControllerDb, shipped: ControllerDb, modelId: string): ControllerDb {
  const now = { ...seedOfModel(shipped, modelId), issues: shipped.issues.filter((i) => i.modelIds.includes(modelId) || !i.modelIds.length) };
  const was = seedOfModel(game, modelId);
  const without = <T extends { id: string }>(list: readonly T[], gone: readonly T[]) => list.filter((x) => !gone.some((g) => g.id === x.id));
  return withModelsOf(now, {
    models: without(game.models, was.models), inputs: without(game.inputs, was.inputs), layouts: without(game.layouts, was.layouts),
    mappings: without(game.mappings, was.mappings),
    issues: game.issues.flatMap((i) => {
      if (!i.modelIds.length) return [];
      if (!i.modelIds.includes(modelId)) return [i];
      const modelIds = i.modelIds.filter((id) => id !== modelId);
      return modelIds.length || i.keys?.length ? [{ ...i, modelIds }] : [];
    }),
  });
}

/** What the game does with a record: without who wrote it, when, and how sure they were. */
const PAPERWORK = ['updatedAt', 'editedBy', 'sources', 'tested', 'status', 'image', 'notes'];
const asUsed = (v: unknown): unknown => (Array.isArray(v) ? v.map(asUsed)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== undefined && !PAPERWORK.includes(k))
    .sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, asUsed(x)])) : v);
const byId = <T extends { id: string }>(list: readonly T[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
const inOrder = (m: BrowserMapping) => ({ ...m, channels: [...m.channels].sort((a, b) => a.channel - b.channel || (a.hat ?? '').localeCompare(b.hat ?? '')) });
/** Whether the game's built-in data has this one mapping as it is here now. */
export function mappingIsCurrent(game: ControllerDb, mapping: BrowserMapping): boolean {
  const there = game.mappings.find((m) => m.id === mapping.id);
  return !!there && JSON.stringify(asUsed(inOrder(there))) === JSON.stringify(asUsed(inOrder(mapping)));
}
/** Whether the game's built-in data has this controller's shipped mappings and issues as they are here now. */
export function gameIsCurrent(game: ControllerDb, db: ControllerDb, modelId: string): boolean {
  const text = (d: ControllerDb) => {
    const { models, inputs, layouts, mappings } = seedOfModel(d, modelId);
    return JSON.stringify(asUsed([byId(models), byId(inputs), byId(layouts), byId(mappings).map(inOrder),
      byId(d.issues.filter((i) => i.modelIds.includes(modelId))).map((i) => ({ ...i, modelIds: [] }))]));
  };
  return text(game) === text(shippedDb(db));
}
