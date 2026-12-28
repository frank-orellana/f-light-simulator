// Recording a controller: every input asked for one move at a time ("right stick forward"), and
// what the browser read for it (docs/CONTROLLER_DB.md, "Record"). It finds the channel, which way it
// goes and where it rests, which a capture of "what moved" cannot tell. Plain data, fed raw values.
import { stickAxis, type ChannelFact, type KnownInput, type Move, type Source, type Tested } from './db.ts';
import { MOVED } from './capture.ts';
import { mapChannel } from './edit.ts';

/** A stick must go this far, so that brushing it is not taken for the move asked. */
const STICK_MOVED = 0.6;
/** Held still (within STILL) for this long, in ms, a move is taken. */
export const HOLD_MS = 400;
const STILL = 0.05;
/** Back this close to where it started, a channel may be the next one asked for. */
const BACK = 0.2;

/** Power goes up to the front; every other stick's positive way is back, towards the pilot. */
const isPower = (input: KnownInput) => input.actions.some((a) => a.name === 'throttle' || a.name === 'collective');

/**
 * What to ask for, in order. It starts with the sticks let go, power and levers down, switches up
 * (away from the pilot) and knobs in the middle, and leaves all but the knobs that way again.
 * Nothing for a stick nobody said the direction of: that is asked first (Recorder.turnTo).
 */
export function movesOf(input: KnownInput): Move[] {
  switch (input.kind) {
    case 'stick': return { x: ['right', 'left'] as Move[], y: ['forward', 'back'] as Move[], none: [] }[stickAxis(input) ?? 'none'];
    case 'switch': return input.positions === 3 ? ['middle', 'down', 'up'] : ['down', 'up'];
    case 'hat': return ['up', 'right', 'down', 'left'];
    case 'slider': return ['up', 'down'];
    case 'knob': return ['clockwise', 'anticlockwise'];
    case 'trigger': return ['pull'];
    case 'button': return ['press'];
  }
}

/** The move that is the input's positive way (ChannelFact.sign); none for what has no two ends. */
function positiveMove(input: KnownInput): Move | null {
  switch (input.kind) {
    case 'stick': return movesOf(input)[0] === 'right' ? 'right' : isPower(input) ? 'forward' : 'back';
    case 'slider': return 'up';
    case 'knob': return 'clockwise';
    case 'trigger': return 'pull';
    default: return null;
  }
}

/** What an input did: its channel, where it rested, and what each move read. */
export interface Recorded { channel: number; rest: number; reads: Partial<Record<Move, number>> }

const round = (v: number) => Math.round(v * 1000) / 1000;

export class Recorder {
  readonly inputs: KnownInput[];
  readonly done = new Map<string, Recorded>();
  /** The input asked for, by its place in inputs; inputs.length once all were. */
  at = 0;
  /** The move of it asked for, by its place in movesOf. */
  move = 0;
  private rest: number[] = [];
  /** Channels away from rest when an input was asked for: another control still springing back. */
  private away = new Set<number>();
  private now: Recorded | null = null;
  /** Where to go on once an input asked for again is read: where it was. */
  private then: number | null = null;
  private held: { channel: number; value: number; since: number } | null = null;
  private readonly known: ReadonlyMap<string, number>;

  /** known: the channel each input had so far, preferred when two move alike. */
  constructor(inputs: readonly KnownInput[], known: ReadonlyMap<string, number> = new Map()) { this.inputs = [...inputs]; this.known = known; }

  get input(): KnownInput | null { return this.inputs[this.at] ?? null; }
  get asked(): Move | null { return this.input ? movesOf(this.input)[this.move] ?? null : null; }
  /** The channel of the input asked for, once its first move was read. */
  get channel(): number | null { return this.now?.channel ?? null; }

  /** All is as asked for at the start: from here. */
  start(values: readonly number[]) { this.rest = [...values]; this.then = null; this.go(0, values); }

  /** Asks for one input again, or ahead of its turn, then goes on from where it was (or from then). */
  visit(at: number, values: readonly number[], then?: number) {
    if (then !== undefined) this.then = then;
    else if (at !== this.at) this.then ??= this.at;
    if (at === this.then) this.then = null;
    this.go(at, values);
  }
  /** One step back: this input from its first move, or the one before it. */
  back(values: readonly number[]) { this.visit(this.move || !this.at ? this.at : this.at - 1, values); }
  /** The stick asked for moves this way (x across, y forward and back), whatever its record said. */
  turnTo(axis: 'x' | 'y', values: readonly number[]) {
    this.inputs[this.at] = { ...this.inputs[this.at], axis };
    this.done.delete(this.inputs[this.at].id); // read for the other moves
    this.go(this.at, values);
  }

  /** Asks for one input, from its first move; what it read before stays until it is read again. */
  private go(at: number, values: readonly number[]) {
    this.at = at;
    this.move = 0;
    this.now = this.held = null;
    this.away = new Set(values.flatMap((v, i) => (Math.abs(v - this.rest[i]) > BACK ? [i] : [])));
  }
  /** On to the next input: this one stays as it was. */
  skip(values: readonly number[]) { const to = this.then ?? this.at + 1; this.then = null; this.go(to, values); }

  /** Each frame, with the time in ms. True when a move was taken. */
  update(values: readonly number[], time: number): boolean {
    const input = this.input;
    if (!input || !this.asked) return false;
    for (const i of this.away) if (Math.abs(values[i] - this.rest[i]) < BACK) this.away.delete(i);
    const channel = this.now ? this.now.channel : this.furthest(values, input);
    if (channel === null || !this.isMove(values[channel], input, channel)) { this.held = null; return false; }
    const value = values[channel];
    if (this.held?.channel !== channel || Math.abs(value - this.held.value) > STILL) this.held = { channel, value, since: time };
    if (time - this.held.since < HOLD_MS) return false;
    this.now ??= { channel, rest: this.rest[channel], reads: {} };
    this.now.reads[this.asked!] = value;
    this.held = null;
    if (++this.move < movesOf(input).length) return true;
    this.done.set(input.id, this.now);
    this.skip(values);
    return true;
  }

  /** The free channel furthest from rest: not one another input was found on. */
  private furthest(values: readonly number[], input: KnownInput): number | null {
    const taken = new Set([...this.done].filter(([id]) => id !== input.id).map(([, r]) => r.channel));
    let best: number | null = null, most = 0;
    values.forEach((v, i) => {
      if (taken.has(i) || this.away.has(i)) return;
      // Two that move alike (a trigger as an axis and a button): the one it had, else the first.
      const travel = Math.abs(v - this.rest[i]) + (this.known.get(input.id) === i ? 0.1 : 0);
      if (travel > most + 0.05) { most = travel; best = i; }
    });
    return best;
  }

  /** Whether a channel at this value has made the move asked for. */
  private isMove(value: number, input: KnownInput, channel: number): boolean {
    const least = input.kind === 'stick' ? STICK_MOVED : MOVED;
    if (!this.now) return Math.abs(value - this.rest[channel]) > least;
    const last = Object.values(this.now.reads).at(-1)!;
    // A hat passes its rest between two ways.
    if (input.kind === 'hat') return Math.abs(value - last) > BACK && Math.abs(value - this.now.rest) > BACK;
    // The other way from the middle: on its way there, let go for a moment, it is not there yet.
    if (input.kind === 'stick' && input.selfCentring !== false) return (value - this.now.rest) * Math.sign(this.now.rest - last) > STICK_MOVED;
    return Math.abs(value - last) > least;
  }
}

type Reads = Recorded['reads'];
/** Whether a switch reads the other way round than it did, by its two ends. */
const switchTurned = (was: Reads | undefined, now: Reads) =>
  was?.up !== undefined && was.down !== undefined && now.up !== undefined && now.down !== undefined && (was.down - was.up) * (now.down - now.up) < 0;
const HAT_WAYS: Move[] = ['up', 'right', 'down', 'left'];
/** Whether a hat's ways read other values than they did, though on the same channel. */
const hatDiffers = (was: Reads | undefined, now: Reads) =>
  !!was && HAT_WAYS.some((m) => was[m] !== undefined && now[m] !== undefined && Math.abs(was[m] - now[m]) > BACK);

/** What a recording says of an input's channel, over what its mapping had (a hat has a fact for each way). */
export function recordedFacts(input: KnownInput, r: Recorded, had: readonly ChannelFact[], tested: Tested, source: Source): ChannelFact[] {
  const up = positiveMove(input);
  const other = movesOf(input).find((m) => m !== up);
  const low = other ? r.reads[other]! : r.rest;
  const old = had.filter((c) => c.input === input.id);
  // Which way a switch counts is a choice: as it was, turned round where this browser reads it the other way.
  const signOf = (was?: ChannelFact) => (up ? (r.reads[up]! < low ? -1 : 1)
    : input.kind === 'switch' && switchTurned(was?.reads, r.reads) ? (was?.sign === -1 ? 1 : -1) : was?.sign);
  // What stays where it is left rests at its low end; what springs back, where it was let go.
  const stays = input.kind === 'slider' || (input.kind === 'stick' && input.selfCentring === false);
  const reads = Object.fromEntries(Object.entries(r.reads).map(([m, v]) => [m, round(v)]));
  const fact = (hat?: 'x' | 'y'): ChannelFact => {
    const was = old.find((c) => c.hat === hat);
    return {
      input: input.id, channel: r.channel, ...(hat && { hat }), ...(signOf(was) === -1 && { sign: -1 as const }),
      rest: round(stays ? low : r.rest), reads, status: 'tested', tested, sources: [...(was?.sources ?? []), source].slice(-20),
    };
  };
  return input.kind === 'hat' ? [fact('x'), fact('y')] : [fact()];
}

/** same: as the mapping had it; turned: the other way round; moved: on another channel; new: it had none;
 *  other: a hat whose ways read other values than before, which no mapping can say. */
export type RecordChange = 'same' | 'turned' | 'moved' | 'new' | 'other';
export interface RecordResult { input: KnownInput; change: RecordChange; was: ChannelFact | null; now: ChannelFact }

/** The mapping's own channels with what was recorded, and what that changes; the inputs skipped stay.
 *  had: what it read until now, with what it takes from the mapping for any browser. */
export function applyRecording(channels: readonly ChannelFact[], recorder: Pick<Recorder, 'inputs' | 'done'>, tested: Tested, source: Source, had = channels) {
  let out: ChannelFact[] = [...channels];
  const results: RecordResult[] = [];
  for (const input of recorder.inputs) {
    const r = recorder.done.get(input.id);
    if (!r) continue;
    const facts = recordedFacts(input, r, had, tested, source);
    const was = had.find((c) => c.input === input.id) ?? null;
    out = out.filter((c) => c.input !== input.id);
    for (const f of facts) out = mapChannel(out, f).channels;
    const now = facts[0];
    results.push({ input, was, now, change: !was ? 'new' : was.channel !== now.channel ? 'moved' : (was.sign ?? 1) !== (now.sign ?? 1) ? 'turned'
      : input.kind === 'hat' && hatDiffers(was.reads, now.reads!) ? 'other' : 'same' });
  }
  return { channels: out, results };
}
