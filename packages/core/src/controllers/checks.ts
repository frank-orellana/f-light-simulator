// What the owner still has to check, and what is checked (docs/CONTROLLER_DB.md, "To check"): the
// controllers they have, by layout, by the systems we support. The list is worked out, never kept by
// hand. A check says what each input did on one system, and what the mapping said then: when that
// changes, the input is back on the list. These records are the owner's own: they are kept beside the
// database (ControllerDb), so neither the seed nor the game's file can hold them. No DOM.
import questionsJson from '../data/controllers/questions.json' with { type: 'json' };
import {
  DB_LIMITS, inputsOf, isId, isObj, isTrusted, pick, str, validReads, validTested,
  type BrowserMapping, type ChannelFact, type ControllerDb, type ControllerLayout, type ControllerModel, type KnownInput, type Move, type Platform, type Tested,
  type ValidateOptions,
} from './db.ts';
import { resolvedChannels } from './layouts.ts';
import { isForHere, scoreMapping, type PadSeen } from './match.ts';
import type { SystemInfo } from './system.ts';

/** Where a controller is checked: an engine (Edge and Chrome are one), a system and a platform. */
export interface CheckSystem { id: string; engine: string; os: string; platform: Platform; /** Our Android app: the same engine as the browser there, but a check of one says nothing of the other. */ app?: true }
export const CHECK_SYSTEMS = [
  { id: 'chromium-windows', engine: 'chromium', os: 'windows', platform: 'web' },
  { id: 'firefox-windows', engine: 'gecko', os: 'windows', platform: 'web' },
  { id: 'desktop-windows', engine: 'chromium', os: 'windows', platform: 'electron' },
  { id: 'chromium-android', engine: 'chromium', os: 'android', platform: 'web' },
  { id: 'firefox-android', engine: 'gecko', os: 'android', platform: 'web' },
  { id: 'app-android', engine: 'chromium', os: 'android', platform: 'web', app: true },
  { id: 'quest', engine: 'chromium', os: 'horizon', platform: 'webxr' },
] as const satisfies readonly CheckSystem[];
export type CheckSystemId = typeof CHECK_SYSTEMS[number]['id'];
const isSystem = (v: unknown): v is CheckSystemId => CHECK_SYSTEMS.some((s) => s.id === v);
const systemById = (id: CheckSystemId): CheckSystem => CHECK_SYSTEMS.find((s) => s.id === id)!;

/** The system on the list that this one is; null for one we do not check on (a Mac). app: in the Android app. */
export function checkSystemOf(sys: Pick<SystemInfo, 'engine' | 'os' | 'platform'>, app = false): CheckSystemId | null {
  const found = (CHECK_SYSTEMS as readonly CheckSystem[]).find((s) => s.engine === sys.engine && s.os === sys.os && s.platform === sys.platform && !!s.app === app);
  return (found?.id as CheckSystemId | undefined) ?? null;
}

const ENGINES: Record<string, string> = { firefox: 'gecko', safari: 'webkit', chrome: 'chromium', edge: 'chromium', opera: 'chromium', electron: 'chromium', quest: 'chromium' };
/** The system a test names ("edge 159" on Windows). */
const systemOfTest = (t: Tested): CheckSystemId | null =>
  checkSystemOf({ engine: ENGINES[t.browser.toLowerCase().split(' ')[0]] ?? '', os: t.os, platform: t.platform });

// --- The records.

/** Where an input reads: what a check compares. sign only when turned round. */
export interface ReadsAs { channel: number; hat?: 'x' | 'y'; sign?: -1 }
/** right: it does what the mapping says; wrong: it does not, and the mapping was left so;
 *  unreported: moved, and the browser showed nothing; skipped: the owner can't check it (note says why). */
export const CHECK_RESULTS = ['right', 'wrong', 'unreported', 'skipped'] as const;
export type CheckResult = typeof CHECK_RESULTS[number];
export interface CheckedInput {
  input: string;
  result: CheckResult;
  /** What the mapping said there when it was checked (after a correction): once it says otherwise, this is out of date. */
  mapped: ReadsAs[];
  /** right: what the mapping said before it was corrected; wrong: what the input really read. */
  was?: ReadsAs[];
  found?: ReadsAs[];
  /** What each move read, to compare another system's with. */
  reads?: Partial<Record<Move, number>>;
  note?: string;
  /** Who, when and in which browser: an input's own, as a check may be done in parts. */
  tested: Tested;
}
/** One layout on one system. Another check of it takes the place of what it checks again. */
export interface ControllerCheck {
  id: string; // `${layoutId}/${system}`
  layoutId: string;
  system: CheckSystemId;
  inputs: CheckedInput[];
  /** This controller can't be connected this way there, and why: it leaves the list. */
  impossible?: { reason: string; tested: Tested };
  updatedAt: number;
}
/** What the owner said to one of the questions in questions.json, by its id. */
export interface CheckAnswer { id: string; answer: 'right' | 'wrong' | 'note'; note?: string; tested: Tested; updatedAt: number }
/** Whether the owner has a controller, by the model's id. Without one: whether they ever tested it. */
export interface OwnedController { id: string; have: boolean; updatedAt: number }

export interface OwnerChecks { checks: ControllerCheck[]; answers: CheckAnswer[]; owned: OwnedController[] }
export const emptyChecks = (): OwnerChecks => ({ checks: [], answers: [], owned: [] });
export const CHECK_LIST_OF = { check: 'checks', answer: 'answers', owned: 'owned' } as const;
export type CheckKind = keyof typeof CHECK_LIST_OF;
export const CHECK_KINDS = Object.keys(CHECK_LIST_OF) as CheckKind[];
export type CheckRecord = ControllerCheck | CheckAnswer | OwnedController;
export interface CheckEntry { kind: CheckKind; value: CheckRecord }
export const checkId = (layoutId: string, system: CheckSystemId) => `${layoutId}/${system}`;

/** Something only a person can tell, written by an agent in questions.json. A new question gets a new
 *  id: an answer is to the one it was asked. */
export interface CheckQuestion { id: string; modelId: string; inputId?: string; layoutId?: string; system?: CheckSystemId; en: string; es: string }
export const CHECK_QUESTIONS = questionsJson as CheckQuestion[];

// --- Checking what reaches the server.

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const optNote = (v: unknown) => v === undefined || str(DB_LIMITS.long)(v);
const isTested = (v: unknown): v is Tested => v !== undefined && validTested(v);
const validReadsAs = (v: unknown) => Array.isArray(v) && v.length <= 4 && v.every((r) => isObj(r)
  && Number.isInteger(r.channel) && (r.channel as number) >= 0 && (r.channel as number) < 320
  && (r.hat === undefined || r.hat === 'x' || r.hat === 'y') && (r.sign === undefined || r.sign === -1));
const readsAs = (v: unknown) => (v as Record<string, unknown>[]).map((r) => pick<ReadsAs>(r, ['channel', 'hat', 'sign']));

function validChecked(v: unknown): v is CheckedInput {
  return isObj(v) && isId(v.input) && CHECK_RESULTS.includes(v.result as CheckResult) && validReadsAs(v.mapped)
    && (v.was === undefined || validReadsAs(v.was)) && (v.found === undefined || validReadsAs(v.found))
    && validReads(v.reads) && optNote(v.note) && isTested(v.tested);
}

function validateCheck(v: Record<string, unknown>): Result<ControllerCheck> {
  if (!isId(v.layoutId) || !isSystem(v.system) || v.id !== checkId(v.layoutId as string, v.system)) return fail('check.id');
  if (!Array.isArray(v.inputs) || v.inputs.length > DB_LIMITS.list || !v.inputs.every(validChecked)) return fail('check.inputs');
  if (new Set(v.inputs.map((i) => i.input)).size !== v.inputs.length) return fail('check.inputs.duplicate');
  const no = v.impossible;
  if (no !== undefined && !(isObj(no) && str(DB_LIMITS.long)(no.reason) && isTested(no.tested))) return fail('check.impossible');
  const value = pick<ControllerCheck>(v, ['id', 'layoutId', 'system', 'impossible', 'updatedAt']);
  value.inputs = v.inputs.map((i) => ({
    ...pick<CheckedInput>(i as unknown as Record<string, unknown>, ['input', 'result', 'reads', 'note', 'tested']), mapped: readsAs(i.mapped),
    ...(i.was && { was: readsAs(i.was) }), ...(i.found && { found: readsAs(i.found) }),
  }));
  return { ok: true, value };
}

/** One of the owner's records. Never one an agent or the seed writes (opts.seed), as with "tested". */
export function validateCheckRecord(kind: CheckKind, v: unknown, opts: ValidateOptions = {}): Result<CheckRecord> {
  if (opts.seed) return fail('owner_only');
  if (!isObj(v) || !isId(v.id) || typeof v.updatedAt !== 'number') return fail(kind);
  if (kind === 'check') return validateCheck(v);
  if (kind === 'owned') return typeof v.have === 'boolean' ? { ok: true, value: pick(v, ['id', 'have', 'updatedAt']) } : fail('owned.have');
  if (!['right', 'wrong', 'note'].includes(v.answer as string) || !isTested(v.tested)) return fail('answer');
  if (!optNote(v.note) || (v.answer === 'note' && !v.note)) return fail('answer.note');
  return { ok: true, value: pick(v, ['id', 'answer', 'note', 'tested', 'updatedAt']) };
}

/** Whether what a record is about is there: a check's layout and inputs, an owned model. */
export function checkRefersTo(db: ControllerDb, kind: CheckKind, value: CheckRecord): boolean {
  if (kind === 'answer') return true;
  if (kind === 'owned') return db.models.some((m) => m.id === value.id);
  const { layoutId, inputs } = value as ControllerCheck;
  const layout = db.layouts.find((l) => l.id === layoutId);
  return !!layout && inputs.every((c) => db.inputs.some((i) => i.id === c.input && i.modelId === layout.modelId));
}

// --- What a layout reads on a system.

/** A system as the matcher takes it: its newest browser, no family in particular. */
const infoOf = (s: CheckSystem): SystemInfo => ({ browser: s.engine, engine: s.engine, version: Infinity, os: s.os, platform: s.platform });

/** The mapping the game would read a layout with on a system, or null when none is for there. pad: the
 *  controller connected, whose counts decide too; sys: the very browser. */
export function mappingFor(db: Pick<ControllerDb, 'mappings'>, layout: ControllerLayout, system: CheckSystemId, here: { pad?: PadSeen; sys?: SystemInfo } = {}): BrowserMapping | null {
  let best: BrowserMapping | null = null, most = -Infinity;
  for (const m of db.mappings) {
    if (m.layoutId !== layout.id) continue;
    const { standard = false, axes = 0, buttons = 0 } = here.pad ?? m.when;
    const fit = scoreMapping({ ...layout, names: ['it'] }, m, { key: 'it', id: 'it', standard, axes, buttons }, here.sys ?? infoOf(systemById(system)));
    if (fit && isForHere(fit) && fit.score > most) { best = m; most = fit.score; }
  }
  return best;
}

const plain = (c: Pick<ChannelFact, 'channel' | 'hat' | 'sign'>): ReadsAs => ({ channel: c.channel, ...(c.hat && { hat: c.hat }), ...(c.sign === -1 && { sign: -1 as const }) });
/** Where an input reads among these channels, a hat's two ways in one order. */
export const readsOf = (channels: readonly ChannelFact[], input: string): ReadsAs[] =>
  channels.filter((c) => c.input === input).map(plain).sort((a, b) => (a.hat ?? '').localeCompare(b.hat ?? '') || a.channel - b.channel);
const sameReads = (a: readonly ReadsAs[], b: readonly ReadsAs[]) =>
  a.length === b.length && a.every((r, i) => r.channel === b[i].channel && r.hat === b[i].hat && (r.sign ?? 1) === (b[i].sign ?? 1));

/** These channels, each with what its input's moves read on any system, where the mapping does not
 *  say it itself: how Record tells a switch that another browser reads the other way round. */
export function withKnownReads(channels: readonly ChannelFact[], checks: readonly ControllerCheck[], layoutId: string): ChannelFact[] {
  return channels.map((c) => {
    if (c.reads) return c;
    const mapped = readsOf(channels, c.input);
    const known = checks.filter((k) => k.layoutId === layoutId).flatMap((k) => k.inputs)
      .find((i) => i.input === c.input && i.result === 'right' && i.reads && sameReads(i.mapped, mapped));
    return known ? { ...c, reads: known.reads } : c;
  });
}

// --- The list.

/** never: not checked there; unmapped: nor does the mapping say where it is; changed: the mapping says
 *  something else since; wrong: found wrong, and not corrected. */
export type OpenReason = 'never' | 'unmapped' | 'changed' | 'wrong';
export interface InputState { input: KnownInput; open: OpenReason | null; checked?: CheckedInput; /** Tested on this system in the mapping itself. */ tested?: Tested }
export interface CheckLine {
  model: ControllerModel; layout: ControllerLayout; system: CheckSystemId;
  mapping: BrowserMapping | null; check?: ControllerCheck;
  inputs: InputState[];
  /** The inputs still to check. */
  open: InputState[];
  /** Nothing left: all inputs done, or not possible there. A controller with no inputs yet is not done. */
  done: boolean;
}

/** One layout on one system. */
export function checkLine(db: ControllerDb, own: OwnerChecks, layout: ControllerLayout, system: CheckSystemId, here: { pad?: PadSeen; sys?: SystemInfo } = {}): CheckLine | null {
  const model = db.models.find((m) => m.id === layout.modelId);
  if (!model) return null;
  const mapping = mappingFor(db, layout, system, here);
  const channels = mapping ? resolvedChannels(db, mapping) : [];
  const check = own.checks.find((c) => c.id === checkId(layout.id, system));
  const inputs = inputsOf(db, model.id).map((input): InputState => {
    const checked = check?.inputs.find((c) => c.input === input.id);
    const facts = channels.filter((c) => c.input === input.id);
    // A test kept in the mapping counts for the system it names.
    const tested = facts.length && facts.every((c) => isTrusted(c.status) && c.tested && systemOfTest(c.tested) === system) ? facts[0].tested : undefined;
    const now = checked && sameReads(checked.mapped, readsOf(channels, input.id));
    const state = (open: OpenReason | null): InputState => ({ input, open, ...(checked && { checked }), ...(tested && { tested }) });
    if (checked?.result === 'skipped') return state(null);
    if (checked && now && checked.result !== 'wrong') return state(null);
    if (tested && !(checked && now && checked.tested.at >= tested.at)) return state(null);
    if (checked) return state(now ? 'wrong' : 'changed');
    return state(facts.length ? 'never' : 'unmapped');
  });
  const open = check?.impossible ? [] : inputs.filter((i) => i.open);
  return { model, layout, system, mapping, ...(check && { check }), inputs, open, done: !!check?.impossible || (inputs.length > 0 && !open.length) };
}

/** A VR remote is only there in WebXR, and nothing else is. */
export const systemsOf = (layout: Pick<ControllerLayout, 'names'>): CheckSystemId[] => {
  const remote = layout.names.some((n) => n.startsWith('xr:'));
  return CHECK_SYSTEMS.filter((s) => (s.platform === 'webxr') === remote).map((s) => s.id);
};

/** Whether the owner has a controller: as they said, else whether they ever tested it. */
export function hasController(db: ControllerDb, own: OwnerChecks, modelId: string): boolean {
  const said = own.owned.find((o) => o.id === modelId);
  if (said) return said.have;
  const layouts = new Set(db.layouts.filter((l) => l.modelId === modelId).map((l) => l.id));
  return db.inputs.some((i) => i.modelId === modelId && isTrusted(i.status) && !!i.tested)
    || db.mappings.some((m) => layouts.has(m.layoutId) && m.channels.some((c) => isTrusted(c.status) && !!c.tested))
    || own.checks.some((c) => layouts.has(c.layoutId) && c.inputs.length > 0);
}

/** Every layout of every controller the owner has, on every system it can be on. */
export function checkLines(db: ControllerDb, own: OwnerChecks): CheckLine[] {
  const have = db.models.filter((m) => hasController(db, own, m.id)).sort((a, b) => a.name.localeCompare(b.name));
  return have.flatMap((m) => db.layouts.filter((l) => l.modelId === m.id)
    .flatMap((l) => systemsOf(l).flatMap((s) => checkLine(db, own, l, s) ?? [])));
}

export interface QuestionState { question: CheckQuestion; model: ControllerModel; input?: KnownInput; layout?: ControllerLayout; answer?: CheckAnswer }
/** The questions about controllers the owner has, with what they answered. */
export const questionStates = (db: ControllerDb, own: OwnerChecks, questions: readonly CheckQuestion[] = CHECK_QUESTIONS): QuestionState[] =>
  questions.flatMap((question) => {
    const model = db.models.find((m) => m.id === question.modelId);
    if (!model || !hasController(db, own, model.id)) return [];
    return [{
      question, model, input: db.inputs.find((i) => i.id === question.inputId), layout: db.layouts.find((l) => l.id === question.layoutId),
      answer: own.answers.find((a) => a.id === question.id),
    }];
  });

/** A check with these inputs put in: what they said before goes, the rest stays. Checking one says that
 *  it can be connected there after all. */
export function withChecked(own: OwnerChecks, layoutId: string, system: CheckSystemId, inputs: readonly CheckedInput[]): ControllerCheck {
  const id = checkId(layoutId, system);
  const kept = own.checks.find((c) => c.id === id)?.inputs.filter((c) => !inputs.some((n) => n.input === c.input)) ?? [];
  return { id, layoutId, system, inputs: [...kept, ...inputs], updatedAt: 0 };
}

/** A check without what it said of one input: it is asked for again. */
export const withoutChecked = (check: ControllerCheck, input: string): ControllerCheck => ({ ...check, inputs: check.inputs.filter((c) => c.input !== input) });
