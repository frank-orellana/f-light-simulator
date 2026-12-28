// What a recording (record.ts) says of a layout on one system, for the "To check" list (checks.ts):
// the check to save when it does what the mapping says, and the correction to save with it when not.
import type { BrowserMapping, ChannelFact, ControllerDb, ControllerLayout, KnownInput, Source, Tested } from './db.ts';
import { resolvedChannels } from './layouts.ts';
import type { PadSeen } from './match.ts';
import { applyRecording, type Recorder, type RecordResult } from './record.ts';
import type { SystemInfo } from './system.ts';
import { mappingFor, readsOf, withKnownReads, type CheckedInput, type CheckSystemId, type OwnerChecks, type ReadsAs } from './checks.ts';

export interface CheckRecording {
  db: ControllerDb; own: OwnerChecks; layout: ControllerLayout; system: CheckSystemId;
  pad: PadSeen; sys: SystemInfo;
  /** The mapping a correction goes into: this browser's own, saved or not yet, or the default. */
  into: BrowserMapping;
  recorder: Pick<Recorder, 'inputs' | 'done'>;
  /** Moved, but the browser showed nothing. */
  unreported: ReadonlySet<string>;
  /** Can't be checked, and why. */
  skipped: ReadonlyMap<string, string>;
  tested: Tested; source: Source;
}

export interface CheckOutcome {
  /** What does otherwise than the mapping says. */
  changes: RecordResult[];
  /** Unreported here, though the mapping has them. */
  missing: KnownInput[];
  /** On the channel the mapping says, but which way round it was before is not known. */
  wayUnknown: KnownInput[];
  /** The corrected mapping; null when nothing in it can or need be corrected. */
  mapping: BrowserMapping | null;
  /** The check, with that correction saved. */
  corrected: CheckedInput[];
  /** The check, with the mapping left as it is: what differs is wrong. */
  asIs: CheckedInput[];
}

export function checkRecording(o: CheckRecording): CheckOutcome {
  const { db, layout, system, into, recorder, tested, source } = o;
  const had = withKnownReads(resolvedChannels(db, into), o.own.checks, layout.id);
  const { results } = applyRecording([], recorder, tested, source, had);
  const changes = results.filter((r) => r.change !== 'same');
  const unreported = recorder.inputs.filter((i) => o.unreported.has(i.id) && !recorder.done.has(i.id));
  const missing = unreported.filter((i) => readsOf(had, i.id).length);
  const wayUnknown = results.filter((r) => r.change === 'same' && (r.input.kind === 'switch' || r.input.kind === 'hat') && !r.was?.reads).map((r) => r.input);

  // Only what differs goes into the mapping: the rest is as the default says, and the check holds that.
  const fixable = changes.filter((r) => r.change !== 'other').map((r) => r.input);
  let mapping: BrowserMapping | null = null;
  if (fixable.length || missing.length) {
    const gone = new Set(missing.map((i) => i.id));
    const channels = applyRecording(into.channels, { inputs: fixable, done: recorder.done }, tested, source, had).channels.filter((c) => !gone.has(c.input));
    const absent = [...(into.absent ?? []).filter((id) => !recorder.done.has(id) && !gone.has(id)), ...gone];
    const all = channels.every((c) => c.status === 'tested' || c.status === 'shipped');
    mapping = { ...into, channels, absent: absent.length ? absent : undefined, ...(all && into.status !== 'shipped' && { status: 'tested' as const, tested }) };
  }

  const reads = (d: ControllerDb): ChannelFact[] => {
    const m = mappingFor(d, layout, system, { pad: o.pad, sys: o.sys });
    return m ? resolvedChannels(d, m) : [];
  };
  const before = reads(db);
  const after = mapping ? reads({ ...db, mappings: [...db.mappings.filter((m) => m.id !== mapping!.id), mapping] }) : before;
  const list = (fixed: boolean): CheckedInput[] => {
    const now = fixed ? after : before;
    const base = (i: KnownInput) => ({ input: i.id, mapped: readsOf(now, i.id), tested });
    const was = (i: KnownInput): { was?: ReadsAs[] } => { const r = readsOf(before, i.id); return r.length ? { was: r } : {}; };
    return [
      ...results.map((r): CheckedInput => {
        const it = { ...base(r.input), reads: r.now.reads };
        if (r.change === 'same') return { ...it, result: 'right' };
        if (fixed && r.change !== 'other') return { ...it, result: 'right', ...was(r.input) };
        const facts = applyRecording([], { inputs: [r.input], done: recorder.done }, tested, source, had).channels;
        return { ...it, result: 'wrong', found: readsOf(facts, r.input.id) };
      }),
      ...unreported.map((i): CheckedInput => (!missing.includes(i) ? { ...base(i), result: 'unreported' }
        : fixed ? { ...base(i), result: 'unreported', ...was(i) } : { ...base(i), result: 'wrong', found: [] })),
      ...recorder.inputs.filter((i) => o.skipped.has(i.id)).map((i): CheckedInput => ({ ...base(i), result: 'skipped', note: o.skipped.get(i.id) })),
    ];
  };
  return { changes, missing, wayUnknown, mapping, corrected: list(true), asIs: list(false) };
}
