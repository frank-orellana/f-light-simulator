// Joining two entries for the same controller (docs/CONTROLLER_DB.md, "Merging"): the one left
// takes the other's layouts (with the names they go by), mappings, inputs and issues.
import { inputsOf, type BrowserMapping, type ChannelFact, type ControllerDb, type ControllerLayout, type ControllerModel, type Fact, type FactStatus, type KnownInput } from './db.ts';
import { isSharedKey } from '../controllerInfo.ts';
import type { Entry } from './edit.ts';
import { gamepadParts } from './gamepadParts.ts';
import { mappingsOf, resolvedChannels, sameBrowsers } from './layouts.ts';

/** An id not taken yet: the one given, or with -2, -3... */
export function freeId(id: string, taken: ReadonlySet<string>): string {
  let out = id;
  for (let n = 2; taken.has(out); n++) out = `${id}-${n}`;
  return out;
}

const tail = (id: string) => id.slice(id.lastIndexOf('/') + 1);
const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** A button's number in its label: 9 in "Button B3 (9)" and in "Button 9". */
const buttonNumber = (i: KnownInput) => (i.kind === 'button' ? /\((\d+)\)/.exec(i.label)?.[1] ?? /^button (\d+)/i.exec(i.label)?.[1] : undefined);

/** Which input of one controller is which of the other: from's input id to into's, or null for
 *  one it does not have. Sure signs first; each input of into is used once, except that a
 *  gamepad's inputs that are the same part (gamepadParts.ts), such as "RB" and "Button 6", all
 *  go to that one. */
export function matchInputs(db: ControllerDb, from: string, into: string): Record<string, string | null> {
  const ours = inputsOf(db, from);
  const theirs = inputsOf(db, into);
  const out: Record<string, string | null> = Object.fromEntries(ours.map((i) => [i.id, null]));
  const used = new Set<string>();
  const ourParts = gamepadParts(db, from), theirParts = gamepadParts(db, into);
  const samePart = (a: KnownInput, b: KnownInput) => ourParts.has(a.id) && ourParts.get(a.id) === theirParts.get(b.id);
  const rules: ((a: KnownInput, b: KnownInput) => boolean)[] = [
    (a, b) => tail(a.id) === tail(b.id),
    (a, b) => same(a.label, b.label),
    (a, b) => buttonNumber(a) !== undefined && buttonNumber(a) === buttonNumber(b),
    samePart,
    (a, b) => a.kind === b.kind && same(a.short, b.short),
  ];
  for (const rule of rules) for (const a of ours) {
    if (out[a.id]) continue;
    const b = theirs.find((x) => !used.has(x.id) && rule(a, x));
    if (b) { out[a.id] = b.id; used.add(b.id); }
  }
  for (const a of ours) {
    const b = out[a.id] ? undefined : theirs.find((x) => samePart(a, x));
    if (b && ours.every((o) => out[o.id] !== b.id || canBeOne(db, o.id, a.id))) out[a.id] = b.id;
  }
  return out;
}

/** Whether two inputs of one controller can become one: not when a mapping has them on different
 *  channels, as they are then two controls. */
export const canBeOne = (db: ControllerDb, a: string, b: string): boolean => !db.mappings.some((m) => {
  const all = resolvedChannels(db, m);
  const [x, y] = [a, b].map((id) => all.filter((c) => c.input === id));
  return x.some((c) => y.some((d) => d.channel !== c.channel));
});

/** Inputs of from that into does not have yet, as new inputs of into: a start to check, so all
 *  guessed. Copying the same ones twice adds nothing. note: where they came from. */
export function inputsToCopy(db: ControllerDb, from: string, into: string, note: Fact['sources'][number]): KnownInput[] {
  const match = matchInputs(db, from, into);
  const parts = gamepadParts(db, from);
  const taken = new Set(db.inputs.map((i) => i.id));
  const seen = new Set<string>();
  let order = Math.max(0, ...inputsOf(db, into).map((i) => i.order));
  return inputsOf(db, from).filter((i) => {
    const part = parts.get(i.id);
    if (match[i.id] || (part && seen.has(part))) return false;
    if (part) seen.add(part);
    return true;
  }).map((i) => {
    const id = freeId(`${into}/${tail(i.id)}`, taken);
    taken.add(id);
    return {
      ...i, id, modelId: into, order: ++order, status: 'guessed', tested: undefined, sources: [...i.sources, note],
      actions: i.actions.map((a) => ({ name: a.name, ...(a.way && { way: a.way }), status: 'guessed', sources: a.sources })),
    };
  });
}

const RANK: Record<FactStatus, number> = { guessed: 0, looked_up: 1, tested: 2, shipped: 3 };
/** The better known fact wins; between equals, the owner's over the seed's, then the kept one. What
 *  the owner wrote gives way only to something tried, not to what was looked up. */
const otherWins = (kept: Fact, other: Fact) => (RANK[other.status] > RANK[kept.status] && !(kept.editedBy === 'owner' && other.editedBy === 'seed' && RANK[other.status] < RANK.tested))
  || (RANK[other.status] === RANK[kept.status] && kept.editedBy === 'seed' && other.editedBy !== 'seed');
const joinSources = (a: Fact['sources'], b: Fact['sources']) =>
  [...a, ...b.filter((s) => !a.some((x) => JSON.stringify(x) === JSON.stringify(s)))];

/** The kept record with what only the other one knows; null when that is nothing. */
function fillIn<T extends Fact>(kept: T, other: T, skip: readonly string[]): T | null {
  const extra = Object.entries(other).filter(([k, v]) => v !== undefined && !skip.includes(k) && (kept as Record<string, unknown>)[k] === undefined);
  return extra.length ? { ...Object.fromEntries(extra), ...kept, sources: joinSources(kept.sources, other.sources) } as T : null;
}

function joinInput(kept: KnownInput, other: KnownInput): KnownInput | null {
  if (!otherWins(kept, other)) {
    const base = !kept.actions.length && other.actions.length ? { ...kept, actions: other.actions } : kept;
    return fillIn(base, other, ['tested']) ?? (base === kept ? null : base);
  }
  return {
    ...kept, ...other, id: kept.id, modelId: kept.modelId, order: kept.order,
    actions: other.actions.length ? other.actions : kept.actions, sources: joinSources(kept.sources, other.sources),
  };
}

/** The layout of a controller a new one would repeat: the same kind (and, for "other", the same way). */
export const layoutLike = (db: ControllerDb, modelId: string, kind: ControllerLayout['kind'], via?: string) =>
  db.layouts.find((l) => l.modelId === modelId && l.kind === kind && (kind !== 'other' || same(l.via, via) || (!l.via && !via)));

const sameCounts = (a: BrowserMapping, b: BrowserMapping) => a.when.axes === b.when.axes && a.when.buttons === b.when.buttons && a.when.standard === b.when.standard;
const readsOf = (channels: readonly ChannelFact[], input: string) => channels.filter((c) => c.input === input)
  .map((c) => `${c.channel}:${c.hat ?? ''}:${c.sign ?? 1}`).sort().join();
/** What b places that a has no place for: neither the input nor its channel is used there. */
const notIn = (a: readonly ChannelFact[], b: readonly ChannelFact[]) =>
  b.filter((c) => !a.some((x) => (x.channel === c.channel || x.input === c.input) && (x.hat ?? '') === (c.hat ?? '')));
/** Whether two mappings for the same browsers can be one: the same counts, and nothing in both arrives
 *  on another channel or turned round. */
const agree = (a: BrowserMapping, b: BrowserMapping) => sameCounts(a, b)
  && a.channels.every((c) => !readsOf(b.channels, c.input) || readsOf(b.channels, c.input) === readsOf(a.channels, c.input));

/**
 * What to write so that into has everything from has: write these in order, then remove from.
 * Nothing is lost if that stops half way. inputs says which input is which (matchInputs), and two
 * may be the same one (canBeOne); any other is added. A layout joins the one of its kind there, with
 * its names and mappings, unless both have a mapping for the same browsers that say different things:
 * then it stays a layout of its own, so nothing is lost. mappingsFrom: a mapping of either whose
 * channels the others get where they have none (missingChannels). Images are the server's: the caller
 * copies from's.
 */
export function mergeModels(
  db: ControllerDb, from: string, into: string, inputs: Record<string, string | null>, mappingsFrom?: { mapping: string; note: Fact['sources'][number] },
): Entry[] {
  const a = db.models.find((m) => m.id === from);
  const b = db.models.find((m) => m.id === into);
  if (!a || !b || from === into) return [];
  const out: Entry[] = [];

  const model = fillIn<ControllerModel>(b, a, ['image', 'tested']);
  if (model) out.push({ kind: 'model', value: model });

  const theirs = inputsOf(db, into);
  const inputIds = new Set(db.inputs.map((i) => i.id));
  const kept = new Map(theirs.map((i) => [i.id, i]));
  const changed = new Set<string>();
  const inputNow = new Map<string, string>();
  let order = Math.max(0, ...theirs.map((i) => i.order));
  const parts = gamepadParts(db, from);
  for (const i of inputsOf(db, from)) {
    // One added just now that is the same part of a gamepad: one input, not two.
    const twin = [...inputNow.keys()].find((o) => parts.has(i.id) && parts.get(o) === parts.get(i.id) && canBeOne(db, o, i.id));
    const target = kept.get(inputs[i.id] ?? (twin && inputNow.get(twin)) ?? '');
    const match = target && [...inputNow].every(([o, id]) => id !== target.id || canBeOne(db, o, i.id)) ? target : undefined;
    if (match) {
      inputNow.set(i.id, match.id);
      const joined = joinInput(match, i);
      if (joined) { kept.set(match.id, joined); changed.add(match.id); }
    } else {
      const id = freeId(`${into}/${tail(i.id)}`, inputIds);
      inputIds.add(id);
      inputNow.set(i.id, id);
      kept.set(id, { ...i, id, modelId: into, order: ++order });
      changed.add(id);
    }
  }

  for (const id of changed) out.push({ kind: 'input', value: kept.get(id)! });

  const moved = (id: string) => inputNow.get(id) ?? id;
  const layoutIds = new Set(db.layouts.map((l) => l.id));
  const mappingIds = new Set(db.mappings.map((m) => m.id));
  /** Every mapping into will have. */
  let all = db.layouts.filter((l) => l.modelId === into).flatMap((l) => mappingsOf(db, l.id));
  const put = (m: BrowserMapping) => { all = [...all.filter((x) => x.id !== m.id), m]; };
  for (const l of db.layouts.filter((x) => x.modelId === from)) {
    // Whole, not only what differs from the default they had: they may get another one.
    const theirMappings = mappingsOf(db, l.id).map((m): BrowserMapping => ({
      ...m, channels: resolvedChannels(db, m).map((c) => ({ ...c, input: moved(c.input) })), ...(m.absent && { absent: m.absent.map(moved) }),
    }));
    const like = layoutLike(db, into, l.kind, l.via);
    const twin = (m: BrowserMapping) => all.find((x) => x.layoutId === like?.id && sameBrowsers(x.when, m.when));
    const joins = like && theirMappings.every((m) => { const t = twin(m); return !t || !t.channels.length || agree(t, m); });
    const layout: ControllerLayout = joins ? { ...like, names: [...new Set([...like.names, ...l.names])] }
      : { ...l, id: freeId(`${into}/${tail(l.id)}`, layoutIds), modelId: into };
    layoutIds.add(layout.id);
    if (!joins || layout.names.length > like.names.length) out.push({ kind: 'layout', value: layout });
    for (const m of theirMappings) {
      const t = joins ? twin(m) : undefined;
      if (t?.channels.length) {
        const more = notIn(t.channels, m.channels);
        if (more.length) put({ ...t, channels: [...t.channels, ...more], sources: joinSources(t.sources, m.sources).slice(-20) });
        continue;
      }
      const id = t?.id ?? freeId(`${layout.id}/${tail(m.id)}`, mappingIds);
      mappingIds.add(id);
      put({ ...m, id, layoutId: layout.id });
    }
  }
  const source = mappingsFrom && db.mappings.find((m) => m.id === mappingsFrom.mapping);
  if (source) {
    const facts = { ...source, channels: resolvedChannels(db, source).map((c) => ({ ...c, input: moved(c.input) })) };
    // A layout's default first: the others take from it.
    for (const id of new Set(all.map((m) => m.layoutId))) for (const { id: mappingId } of mappingsOf({ mappings: all }, id)) {
      const m = all.find((x) => x.id === mappingId)!;
      const added = missingChannels(facts, m, mappingsFrom.note, resolvedChannels({ mappings: all }, m));
      if (added.length) put({ ...m, channels: [...m.channels, ...added] });
    }
  }
  for (const m of all) if (!db.mappings.includes(m)) out.push({ kind: 'mapping', value: m });

  for (const i of db.issues.filter((x) => x.modelIds.includes(from))) {
    out.push({ kind: 'issue', value: { ...i, modelIds: [...new Set(i.modelIds.map((m) => (m === from ? into : m)))] } });
  }
  return out;
}

/** What another mapping places that this one does not (reads: all it reads now, with what it takes from
 *  the one for any browser): neither the input nor its channel is used here yet. As guesses, since
 *  another browser may number them its own way; none when the two have other counts of axes or buttons,
 *  as a channel's number then means something else. */
export function missingChannels(from: BrowserMapping, to: BrowserMapping, note: Fact['sources'][number], reads: readonly ChannelFact[] = to.channels): ChannelFact[] {
  if (from.id === to.id || from.when.axes !== to.when.axes || from.when.buttons !== to.when.buttons) return [];
  return notIn(reads, from.channels.filter((c) => !to.absent?.includes(c.input)))
    .map((c) => ({ ...c, status: 'guessed', tested: undefined, sources: [...c.sources, note].slice(-20) }));
}

const layoutsOf = (db: ControllerDb, modelId: string) => db.layouts.filter((l) => l.modelId === modelId);

/** An entry for every controller that shares a key (isSharedKey), not for one product. */
export function isSharedModel(db: ControllerDb, modelId: string): boolean {
  const layouts = layoutsOf(db, modelId).filter((l) => l.names.length);
  return layouts.length > 0 && layouts.every((l) => isSharedKey(l.names[0]!));
}

/** Other entries that are probably the same controller: a layout of theirs has a name one of this
 *  one's does too. A key many models share says nothing. */
export function likelyDuplicates(db: ControllerDb, modelId: string): string[] {
  const of = (id: string) => layoutsOf(db, id).flatMap((l) => l.names).filter((k) => !isSharedKey(k));
  const ours = new Set(of(modelId));
  return db.models.filter((m) => m.id !== modelId && of(m.id).some((k) => ours.has(k))).map((m) => m.id);
}
