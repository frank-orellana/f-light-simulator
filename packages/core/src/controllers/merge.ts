// Joining two entries for the same controller (docs/CONTROLLER_DB.md, "Merging"): the one left
// takes the other's connections, layouts (with the ids and keys they match), inputs and issues.
import type { Connection, ControllerDb, ControllerModel, Fact, FactStatus, KnownInput, KnownLayout, LayoutMatch } from './db.ts';
import { isSharedKey } from '../controllerInfo.ts';
import type { Entry } from './edit.ts';
import { gamepadParts } from './gamepadParts.ts';
import { inputsOf, layoutNames } from './match.ts';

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

/** Whether two inputs of one controller can become one: not when a layout has them on different
 *  channels, as they are then two controls. */
export const canBeOne = (db: ControllerDb, a: string, b: string): boolean => !db.layouts.some((l) => {
  const [x, y] = [a, b].map((id) => l.channels.filter((c) => c.input === id));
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

const MATCH_KEYS = ['key', 'standard', 'axes', 'buttons', 'browser', 'minVersion', 'maxVersion', 'os', 'platform'] as const;
export const sameMatch = (a: LayoutMatch, b: LayoutMatch) => MATCH_KEYS.every((k) => a[k] === b[k]);

/** Whether every controller b is for, a is for too: b's key, on b's system, with b's counts. */
export const coversMatch = (a: LayoutMatch, b: LayoutMatch): boolean => layoutNames(a).includes(b.key)
  && MATCH_KEYS.every((k) => k === 'key' || a[k] === undefined || a[k] === b[k]);

/** Whether two layouts can be one: a channel's number means the same only with the same counts. */
export const canJoinLayouts = (a: KnownLayout, b: KnownLayout): boolean => a.id !== b.id && a.connectionId === b.connectionId
  && a.match.axes === b.match.axes && a.match.buttons === b.match.buttons && a.match.standard === b.match.standard;

/** The inputs two layouts map differently: to another channel, or turned round. */
export function layoutDifferences(a: KnownLayout, b: KnownLayout): string[] {
  const of = (l: KnownLayout, input: string) => l.channels.filter((c) => c.input === input)
    .map((c) => `${c.channel}:${c.hat ?? ''}:${c.sign ?? 1}`).sort().join();
  return [...new Set(a.channels.map((c) => c.input))].filter((i) => of(b, i) && of(a, i) !== of(b, i));
}

/** One layout for what two were for (canJoinLayouts): keep, with the other's names, for any
 *  browser or system on which they differ. keep's mappings stay; its gaps are filled as guesses. */
export function joinLayouts(keep: KnownLayout, other: KnownLayout, note: Fact['sources'][number]): KnownLayout {
  const match = { ...keep.match };
  for (const k of ['browser', 'os', 'platform'] as const) if (match[k] !== other.match[k]) delete match[k];
  for (const k of ['minVersion', 'maxVersion'] as const) if (!match.browser || match[k] !== other.match[k]) delete match[k];
  const names = [...new Set([...layoutNames(keep.match), ...layoutNames(other.match)])];
  match.ids = names.filter((n) => n !== match.key || keep.match.ids?.includes(n));
  return { ...keep, match, channels: [...keep.channels, ...missingChannels(other, keep, note)], sources: [...keep.sources, note].slice(-20) };
}

/** The connection of a controller a new one would repeat: the same kind (and, for "other", the same way). */
export const connectionLike = (db: ControllerDb, modelId: string, kind: Connection['kind'], via?: string) =>
  db.connections.find((c) => c.modelId === modelId && c.kind === kind && (kind !== 'other' || same(c.via, via) || (!c.via && !via)));

/**
 * What to write so that into has everything from has: write these in order, then remove from.
 * Nothing is lost if that stops half way. inputs says which input is which (matchInputs), and two
 * may be the same one (canBeOne); any other is added. Layouts are all kept, and replace only an
 * empty one for the same system. mappingsFrom: a layout of either whose mappings the others get
 * where they have none (missingChannels). Images are the server's: the caller copies from's.
 */
export function mergeModels(
  db: ControllerDb, from: string, into: string, inputs: Record<string, string | null>, mappingsFrom?: { layout: string; note: Fact['sources'][number] },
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

  const connIds = new Set(db.connections.map((c) => c.id));
  const layoutIds = new Set(db.layouts.map((l) => l.id));
  const layouts: Entry[] = [];
  for (const c of db.connections.filter((x) => x.modelId === from)) {
    let conn = connectionLike(db, into, c.kind, c.via);
    if (!conn) {
      conn = { ...c, id: freeId(`${into}/${tail(c.id)}`, connIds), modelId: into };
      connIds.add(conn.id);
      out.push({ kind: 'connection', value: conn });
    }
    const connectionId = conn.id;
    for (const l of db.layouts.filter((x) => x.connectionId === c.id)) {
      const empty = db.layouts.find((x) => x.connectionId === connectionId && !x.channels.length && sameMatch(x.match, l.match)
        && !layouts.some((e) => e.value.id === x.id));
      const id = empty?.id ?? freeId(`${connectionId}/${tail(l.id)}`, layoutIds);
      layoutIds.add(id);
      const value: KnownLayout = { ...l, id, connectionId, channels: l.channels.map((ch) => ({ ...ch, input: inputNow.get(ch.input) ?? ch.input })) };
      layouts.push({ kind: 'layout', value });
    }
  }
  const source = mappingsFrom && db.layouts.find((l) => l.id === mappingsFrom.layout);
  if (source) {
    const facts = { ...source, channels: source.channels.map((ch) => ({ ...ch, input: inputNow.get(ch.input) ?? ch.input })) };
    for (const l of layoutsOf(db, into)) if (!layouts.some((e) => e.value.id === l.id)) layouts.push({ kind: 'layout', value: l });
    for (const e of layouts) {
      const l = e.value as KnownLayout;
      const added = missingChannels(facts, l, mappingsFrom.note);
      if (added.length) e.value = { ...l, channels: [...l.channels, ...added] };
    }
  }
  out.push(...layouts.filter((e) => !db.layouts.includes(e.value as KnownLayout)));

  for (const i of db.issues.filter((x) => x.modelIds.includes(from))) {
    out.push({ kind: 'issue', value: { ...i, modelIds: [...new Set(i.modelIds.map((m) => (m === from ? into : m)))] } });
  }
  return out;
}

/** What another layout maps that this one does not: neither the input nor its channel is used
 *  here yet. As guesses, since another browser may number them its own way; none when the two
 *  have other counts of axes or buttons, as a channel's number then means something else. */
export function missingChannels(from: KnownLayout, to: KnownLayout, note: Fact['sources'][number]): KnownLayout['channels'] {
  if (from.id === to.id || from.match.axes !== to.match.axes || from.match.buttons !== to.match.buttons) return [];
  return from.channels.filter((c) => !to.channels.some((x) => (x.channel === c.channel || x.input === c.input) && (x.hat ?? '') === (c.hat ?? '')))
    .map((c) => ({ ...c, status: 'guessed', tested: undefined, sources: [...c.sources, note].slice(-20) }));
}

const layoutsOf = (db: ControllerDb, modelId: string) => {
  const conns = new Set(db.connections.filter((c) => c.modelId === modelId).map((c) => c.id));
  return db.layouts.filter((l) => conns.has(l.connectionId));
};

/** An entry for every controller that shares a key (isSharedKey), not for one product. */
export function isSharedModel(db: ControllerDb, modelId: string): boolean {
  const layouts = layoutsOf(db, modelId);
  return layouts.length > 0 && layouts.every((l) => isSharedKey(l.match.key));
}

/** Other entries that are probably the same controller: a layout of theirs matches a key or an
 *  id that one of this one's does too. A key many models share says nothing. */
export function likelyDuplicates(db: ControllerDb, modelId: string): string[] {
  const of = (id: string) => layoutsOf(db, id).flatMap((l) => layoutNames(l.match)).filter((k) => !isSharedKey(k));
  const ours = new Set(of(modelId));
  return db.models.filter((m) => m.id !== modelId && of(m.id).some((k) => ours.has(k))).map((m) => m.id);
}
