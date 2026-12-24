// Changing the controller database one record at a time, the same way on the server and in
// the dev screen: put, remove (with what depends on it), import the seed, pick what shipped.
import {
  slug, validateDb, type ChannelFact, type ControllerDb, type ControllerModel, type Connection, type KnownInput, type KnownIssue,
  type KnownLayout, type ValidateOptions,
} from './db.ts';
import { coversMatch } from './merge.ts';

export const RECORD_KINDS = ['model', 'input', 'connection', 'layout', 'issue'] as const;
export type RecordKind = typeof RECORD_KINDS[number];

/** The list in ControllerDb each kind lives in. */
export const LIST_OF = { model: 'models', input: 'inputs', connection: 'connections', layout: 'layouts', issue: 'issues' } as const;

export type RecordOf<K extends RecordKind> = K extends 'model' ? ControllerModel : K extends 'input' ? KnownInput
  : K extends 'connection' ? Connection : K extends 'layout' ? KnownLayout : KnownIssue;
export type AnyRecord = ControllerModel | KnownInput | Connection | KnownLayout | KnownIssue;

/** One record and its kind, as the server stores it. */
export interface Entry { kind: RecordKind; value: AnyRecord }

const listOf = (db: ControllerDb, kind: RecordKind) => db[LIST_OF[kind]] as AnyRecord[];

/** The model a record belongs to (null for an issue), for the server's index. */
export function modelIdOf(db: ControllerDb, e: Entry): string | null {
  if (e.kind === 'model') return e.value.id;
  if (e.kind === 'input' || e.kind === 'connection') return (e.value as KnownInput).modelId;
  if (e.kind === 'layout') return db.connections.find((c) => c.id === (e.value as KnownLayout).connectionId)?.modelId ?? null;
  return null;
}

/** The database with one record added or replaced, checked whole (references included). */
export function putRecord(db: ControllerDb, e: Entry, opts: ValidateOptions = {}) {
  const next: ControllerDb = { ...db, [LIST_OF[e.kind]]: [...listOf(db, e.kind).filter((r) => r.id !== e.value.id), e.value] };
  return validateDb(next, opts);
}

/** Removes a record and what hangs on it: a model's inputs, connections and layouts; a
 *  connection's layouts; an input's channels. Issues lose the model from their list. */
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
    const conns = new Set(next.connections.filter((c) => c.modelId === id).map((c) => c.id));
    drop('layout', (l) => !conns.has(l.connectionId));
    drop('connection', (c) => c.modelId !== id);
    drop('input', (i) => i.modelId !== id);
    next.issues = next.issues.map((i) => {
      if (!i.modelIds.includes(id)) return i;
      const changed = { ...i, modelIds: i.modelIds.filter((m) => m !== id) };
      updated.push({ kind: 'issue', value: changed });
      return changed;
    });
  } else if (kind === 'connection') {
    drop('layout', (l) => l.connectionId !== id);
  } else if (kind === 'input') {
    next.layouts = next.layouts.map((l) => {
      if (!l.channels.some((c) => c.input === id)) return l;
      const changed = { ...l, channels: l.channels.filter((c) => c.input !== id) };
      updated.push({ kind: 'layout', value: changed });
      return changed;
    });
  }
  drop(kind, (r) => r.id !== id);
  return { db: next, removed, updated };
}

/** Whether the seed may replace a stored record: only one the seed wrote, still guessed or
 *  looked up. Anything the owner edited, tested or shipped stays as it is. */
export const seedMayReplace = (r: AnyRecord) => r.editedBy === 'seed' && (r.status === 'guessed' || r.status === 'looked_up');

/** The seed's records for one controller: the model, its inputs and connections, their layouts. */
export function seedOfModel(seed: ControllerDb, modelId: string): ControllerDb {
  const connections = seed.connections.filter((c) => c.modelId === modelId);
  const connIds = new Set(connections.map((c) => c.id));
  return {
    models: seed.models.filter((m) => m.id === modelId),
    inputs: seed.inputs.filter((i) => i.modelId === modelId),
    connections,
    layouts: seed.layouts.filter((l) => connIds.has(l.connectionId)),
    issues: [],
  };
}

/** The seed's models that were merged into another one here (merge.ts): gone, with every layout of
 *  theirs on some other model. */
function mergedAway(current: ControllerDb, seed: ControllerDb): Set<string> {
  const out = new Set<string>();
  for (const m of seed.models) {
    if (current.models.some((x) => x.id === m.id)) continue;
    const layouts = seedOfModel(seed, m.id).layouts;
    if (layouts.length && layouts.every((l) => current.layouts.some((x) => coversMatch(x.match, l.match)))) out.add(m.id);
  }
  return out;
}

/** What a seed import writes: records that are new, or that the seed wrote and nobody since. A
 *  model merged into another is not brought back. */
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
 * What the game gets: shipped layouts with their connections, models and inputs, and shipped
 * issues. Facts inside that were never confirmed keep their own status, so the game can still
 * tell a guessed channel from a tested one.
 */
export function shippedDb(db: ControllerDb): ControllerDb {
  const layouts = db.layouts.filter((l) => l.status === 'shipped');
  const connIds = new Set(layouts.map((l) => l.connectionId));
  const connections = db.connections.filter((c) => connIds.has(c.id));
  const modelIds = new Set(connections.map((c) => c.modelId));
  const models = db.models.filter((m) => modelIds.has(m.id)).map(({ image, ...m }) => m);
  // An issue for every controller stays, and one for Gamepad id keys; one only for models
  // that did not ship goes.
  const issues = db.issues.filter((i) => i.status === 'shipped').flatMap((i) => {
    if (!i.modelIds.length) return [i];
    const ids = i.modelIds.filter((m) => modelIds.has(m));
    return ids.length || i.keys?.length ? [{ ...i, modelIds: ids }] : [];
  });
  return { models, inputs: db.inputs.filter((i) => modelIds.has(i.modelId)), connections, layouts, issues };
}

/** A new record's id: the name as a slug and a short random part, so two people adding the
 *  same controller never collide when their databases are merged. */
export function newId(base: string, random: () => number = Math.random): string {
  const tail = Array.from({ length: 6 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)]).join('');
  return `${slug(base)}-${tail}`;
}

/**
 * Maps an input to a channel in one layout: the input's own model properties are untouched.
 * One input per channel (a hat's two ways may share it); the input keeps one channel per way,
 * so mapping it again moves it. Returns the layout's new channels and who lost the channel.
 */
export function mapChannel(channels: readonly ChannelFact[], fact: ChannelFact): { channels: ChannelFact[]; replaced: string[] } {
  const way = fact.hat ?? '';
  const loses = (c: ChannelFact) => c.channel === fact.channel && c.input !== fact.input && !(c.hat && fact.hat && c.hat !== fact.hat);
  const replaced = [...new Set(channels.filter(loses).map((c) => c.input))];
  const kept = channels.filter((c) => !loses(c) && !(c.input === fact.input && (c.hat ?? '') === way));
  return { channels: [...kept, fact], replaced };
}

/** first, with the models of second that it does not have (their inputs, connections, layouts
 *  and issues): a local server's shipped controllers over the ones built into the game. A model
 *  whose layouts first has on another one (merged into it there) is left out. */
export function withModelsOf(first: ControllerDb, second: ControllerDb): ControllerDb {
  const had = new Set(first.models.map((m) => m.id));
  const mergedInto = (id: string) => {
    const { layouts } = seedOfModel(second, id);
    return layouts.length > 0 && layouts.every((l) => first.layouts.some((x) => coversMatch(x.match, l.match)));
  };
  const added = second.models.filter((m) => !had.has(m.id) && !mergedInto(m.id));
  const ids = new Set(added.map((m) => m.id));
  const connections = second.connections.filter((c) => ids.has(c.modelId));
  const connectionIds = new Set(connections.map((c) => c.id));
  const issueIds = new Set(first.issues.map((i) => i.id));
  return {
    models: [...first.models, ...added],
    inputs: [...first.inputs, ...second.inputs.filter((i) => ids.has(i.modelId))],
    connections: [...first.connections, ...connections],
    layouts: [...first.layouts, ...second.layouts.filter((l) => connectionIds.has(l.connectionId))],
    issues: [...first.issues, ...second.issues.filter((i) => !issueIds.has(i.id) && i.modelIds.some((m) => ids.has(m)))],
  };
}

/** The game's built-in controllers with one of them as it is shipped now (shipped: shippedDb of the
 *  manager's data): replaced, added, or taken out when none of its layouts is shipped any more. The
 *  others stay as they are, but for one whose layouts were merged into this. Its shipped issues come
 *  along, and those about no controller in particular, which have no other way in. */
export function withShippedModel(game: ControllerDb, shipped: ControllerDb, modelId: string): ControllerDb {
  const now = { ...seedOfModel(shipped, modelId), issues: shipped.issues.filter((i) => i.modelIds.includes(modelId) || !i.modelIds.length) };
  const was = seedOfModel(game, modelId);
  const without = <T extends { id: string }>(list: readonly T[], gone: readonly T[]) => list.filter((x) => !gone.some((g) => g.id === x.id));
  return withModelsOf(now, {
    models: without(game.models, was.models), inputs: without(game.inputs, was.inputs), connections: without(game.connections, was.connections),
    layouts: without(game.layouts, was.layouts),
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
const inOrder = (l: KnownLayout) => ({ ...l, channels: [...l.channels].sort((a, b) => a.channel - b.channel || (a.hat ?? '').localeCompare(b.hat ?? '')) });
/** Whether the game's built-in data has this one layout as it is here now. */
export function layoutIsCurrent(game: ControllerDb, layout: KnownLayout): boolean {
  const there = game.layouts.find((l) => l.id === layout.id);
  return !!there && JSON.stringify(asUsed(inOrder(there))) === JSON.stringify(asUsed(inOrder(layout)));
}
/** Whether the game's built-in data has this controller's shipped layouts and issues as they are here now. */
export function gameIsCurrent(game: ControllerDb, db: ControllerDb, modelId: string): boolean {
  const text = (d: ControllerDb) => {
    const { models, inputs, connections, layouts } = seedOfModel(d, modelId);
    return JSON.stringify(asUsed([byId(models), byId(inputs), byId(connections), byId(layouts).map(inOrder),
      byId(d.issues.filter((i) => i.modelIds.includes(modelId))).map((i) => ({ ...i, modelIds: [] }))]));
  };
  return text(game) === text(shippedDb(db));
}
