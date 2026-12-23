// The race runner (docs/RACING.md, "Core: the race runner"): each pilot's run on a track,
// from the countdown to the finish, with laps, splits and the missed-gate rules. Holds
// pilots by id, like Simulation, so a multiplayer room can use it as is. Times are the
// caller's sim time, and a crossing's time is interpolated inside the move, so they do not
// depend on frame rate.
import type { SpawnOptions } from '../flightModel.ts';
import { gateCrossing, gateMiddle, type GateCrossing } from '../gates.ts';
import type { Vec3 } from '../math.ts';
import { countedSteps, lapsToFly, type RaceGate, type RaceTrack, type StartSlot } from './track.ts';

/** Seconds of countdown before a standing start. */
export const COUNTDOWN = 3;
/** How far past a gate (m) a crashed aircraft is put back, facing on along the course. */
export const RESPAWN_PAST = 3;
/** Speed (m/s) an airplane is put back in the air at after a crash: RC models' cruise. */
export const AIRPLANE_RESPAWN_SPEED = 14;

/**
 * grid: on a slot, not started. countdown: held until go (standing start). racing: flying
 * the course (a flying start's clock waits for the first gate). finished: done; endless
 * formats never finish.
 */
export type RacePhase = 'grid' | 'countdown' | 'racing' | 'finished';

export interface LapRecord {
  /** Seconds, penalties included. */
  time: number;
  penalty: number;
  /** Missed a gate under the voidLap rule: not counted, not a best. */
  void: boolean;
  /** Seconds from the lap's start at each course step (by sequence index); NaN where missed or not reached. */
  splits: number[];
}

export type RaceEventType = 'go' | 'gate' | 'missed' | 'lap' | 'finish';
export interface RaceEvent {
  type: RaceEventType;
  id: string;
  time: number;
  /** gate and missed: the course step (sequence index) and its gate id. */
  step?: number;
  gate?: string;
  /** lap: the lap just completed (1-based) and its time; whether it is the pilot's best. */
  lap?: number;
  lapTime?: number;
  best?: boolean;
}

export interface RaceSnapshot {
  phase: RacePhase;
  /** Whole seconds left in the countdown; 0 otherwise. */
  countdown: number;
  /** Controls held at idle (the countdown of a standing start). */
  holdControls: boolean;
  /** Run time so far, penalties included; 0 before the clock starts. */
  time: number;
  /** The lap being flown (1-based), and laps to fly (0: endless). */
  lap: number;
  laps: number;
  /** The next course step (1-based) and how many there are. */
  gate: number;
  gates: number;
  /** The gate to fly next and the one after (for the 3D gates and the guide); null when done. */
  nextGate: string | null;
  afterGate: string | null;
  /** The same as course steps (sequence indexes); -1 when none. */
  nextStep: number;
  afterStep: number;
  /** The next gate was missed and must be flown (mustPass). */
  missed: boolean;
  lapTime: number;
  /** Seconds into the lap being flown, penalties not counted (a ghost's clock); -1 when none. */
  lapClock: number;
  lastLap: number | null;
  bestLap: number | null;
  /** Seconds against the best lap at the last gate or lap passed; null without a best to compare. */
  delta: number | null;
  penalties: number;
  /** Place among the pilots (1-based), and how many there are. */
  position: number;
  pilots: number;
}

interface Pilot {
  id: string;
  slot: number;
  phase: RacePhase;
  goAt: number;
  /** The clock's zero; undefined until it starts (a flying start's first gate). */
  runStart: number | undefined;
  /** The first course step has been passed (the clock runs from it on a flying start). */
  started: boolean;
  next: number;
  lapStart: number;
  current: LapRecord;
  laps: LapRecord[];
  completed: number;
  best: LapRecord | undefined;
  penalties: number;
  missedPending: boolean;
  lastPassed: number | undefined;
  /** The last gate passed was flown against its heading (a reversed or two-way step). */
  lastReversed: boolean;
  delta: number | null;
  lastCrossing: number;
  /** Course steps passed in this run, for placing pilots. */
  progress: number;
  finishedAt: number | undefined;
  prev: Vec3 | undefined;
  prevTime: number;
}

const newLap = (n: number): LapRecord => ({ time: 0, penalty: 0, void: false, splits: new Array<number>(n).fill(NaN) });

export class RaceRunner {
  readonly track: RaceTrack;
  private readonly gates: RaceGate[];
  /** The steps that must be flown; the others are waypoints (track.ts, countedSteps). */
  private readonly counted: number[];
  private readonly pilots = new Map<string, Pilot>();
  private readonly listeners = new Set<(e: RaceEvent) => void>();

  /** 0..1: picks each pilot's slot (Math.random; tests pass their own). */
  private readonly random: () => number;

  constructor(track: RaceTrack, random: () => number = Math.random) {
    this.track = track;
    this.random = random;
    const byId = new Map(track.gates.map((g) => [g.id, g]));
    this.gates = track.sequence.map((s) => byId.get(s.gate)!);
    this.counted = countedSteps(track);
  }

  on(listener: (e: RaceEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * A pilot on the grid, on a slot (by index). Default: one at random among those no other
   * pilot has, or among all once every slot is taken (RACING.md, "Start slot").
   */
  addPilot(id: string, slot = this.freeSlot(id)) {
    const p: Pilot = {
      id, slot, phase: 'grid', goAt: 0, runStart: undefined, started: false, next: 0, lapStart: 0,
      current: newLap(this.gates.length), laps: [], completed: 0, best: undefined, penalties: 0,
      missedPending: false, lastPassed: undefined, lastReversed: false, delta: null, lastCrossing: 0, progress: 0,
      finishedAt: undefined, prev: undefined, prevTime: 0,
    };
    this.pilots.set(id, p);
  }

  removePilot(id: string) { this.pilots.delete(id); }

  /** A pilot's start slot: where they line up, and where a restart puts them back. */
  slotOf(id: string): StartSlot { return this.track.slots[this.pilot(id).slot]; }

  private freeSlot(id: string): number {
    const taken = new Set([...this.pilots.values()].filter((p) => p.id !== id).map((p) => p.slot));
    const all = this.track.slots.map((_, i) => i);
    const free = all.filter((i) => !taken.has(i));
    const pool = free.length ? free : all;
    return pool[Math.min(pool.length - 1, Math.floor(this.random() * pool.length))];
  }

  get pilotIds(): string[] { return [...this.pilots.keys()]; }

  /** Starts every pilot on the grid: the countdown (standing start), or racing (flying start). */
  start(time: number) {
    for (const p of this.pilots.values()) if (p.phase === 'grid') this.begin(p, time);
  }

  /**
   * Starts this pilot's run again from the grid at time: the lap in progress is dropped (the
   * only thing that voids it), the session's best lap kept. Put the aircraft on its slot too.
   */
  restart(id: string, time: number) {
    const p = this.pilot(id);
    const best = p.best;
    this.addPilot(id, p.slot);
    this.pilot(id).best = best;
    this.begin(this.pilot(id), time);
  }

  /**
   * The aircraft was put somewhere (a reset, a respawn): no gate counts between where it was
   * and there.
   */
  place(id: string, position: Vec3, time: number) {
    const p = this.pilot(id);
    p.prev = [position[0], position[1], position[2]];
    p.prevTime = time;
  }

  /** Every frame, for each pilot: where its aircraft is now, at sim time. */
  update(time: number, id: string, position: Vec3) {
    const p = this.pilot(id);
    if (p.phase === 'countdown' && time >= p.goAt) {
      p.phase = 'racing';
      this.emit({ type: 'go', id, time: p.goAt });
    }
    const prev = p.prev, prevTime = p.prevTime;
    p.prev = [position[0], position[1], position[2]];
    p.prevTime = time;
    if (p.phase !== 'racing' || !prev) return;

    if (p.started) this.waypoint(p, prev, position);
    const at = (c: GateCrossing) => prevTime + c.t * (time - prevTime);
    const i = p.next;
    const here = this.cross(i, prev, position, true);
    if (here?.result === 'passed') return this.pass(p, i, at(here), here.reversed);
    // Flying the gate after this one while this one is still to do counts as missing it.
    const j = p.started ? this.after(i) : -1;
    const skipped = j >= 0 && this.gates[j] !== this.gates[i] ? this.cross(j, prev, position, false) : null;
    if (here?.result === 'missed') this.miss(p, i, at(here));
    else if (skipped?.result === 'passed') {
      const tc = at(skipped);
      if (this.miss(p, i, tc)) this.pass(p, j, tc, skipped.reversed);
    }
  }

  /**
   * Where to put a pilot's aircraft back after a crash (CrashRule lastGate) or a restart.
   * Past a gate it faces the leg's first waypoint, if it has one, else on through the gate.
   * speed: given to an aircraft put back in the air (airplanes: AIRPLANE_RESPAWN_SPEED).
   */
  respawnPose(id: string, groundAt: (x: number, z: number) => number, speed?: number): { at: Vec3; heading: number; spawn?: SpawnOptions } {
    const p = this.pilot(id);
    if (p.lastPassed === undefined || p.phase !== 'racing') {
      const s = this.track.slots[p.slot];
      return { at: s.position, heading: s.heading, spawn: s.agl ? { agl: s.agl, speed: s.speed } : undefined };
    }
    const g = this.gates[p.lastPassed];
    const through = g.heading + (p.lastReversed ? Math.PI : 0);
    const m = gateMiddle(g);
    const x = m[0] + Math.sin(through) * RESPAWN_PAST, z = m[2] + Math.cos(through) * RESPAWN_PAST;
    const to = this.guideFrom(p.lastPassed);
    const heading = to && Math.hypot(to[0] - x, to[2] - z) > 1 ? Math.atan2(to[0] - x, to[2] - z) : through;
    const agl = Math.max(0, m[1] - groundAt(x, z));
    return { at: [x, 0, z], heading, spawn: agl > 0.5 ? (speed ? { agl, speed } : { agl }) : undefined };
  }

  /** A pilot's completed laps (void ones included), oldest first. */
  laps(id: string): readonly LapRecord[] { return this.pilot(id).laps; }

  bestLap(id: string): LapRecord | undefined { return this.pilot(id).best; }

  /** Total run time once finished (penalties included); undefined before, or for a voided one-way run. */
  result(id: string): number | undefined {
    const p = this.pilot(id);
    if (p.finishedAt === undefined || p.runStart === undefined || p.completed === 0) return undefined;
    return p.finishedAt - p.runStart + p.penalties;
  }

  /** Pilot ids, first place first: by finish and time (laps), or by best lap (endless formats). */
  standings(): string[] {
    const all = [...this.pilots.values()];
    if (lapsToFly(this.track) === 0) {
      return all.sort((a, b) => (a.best?.time ?? Infinity) - (b.best?.time ?? Infinity)).map((p) => p.id);
    }
    return all.sort((a, b) => {
      const fa = this.result(a.id), fb = this.result(b.id);
      if (fa !== undefined || fb !== undefined) return (fa ?? Infinity) - (fb ?? Infinity);
      return b.progress - a.progress || a.lastCrossing - b.lastCrossing;
    }).map((p) => p.id);
  }

  snapshot(id: string, time: number): RaceSnapshot {
    const p = this.pilot(id);
    const n = this.counted.length;
    const done = p.phase === 'finished';
    const clock = p.runStart === undefined || time < p.runStart ? 0 : (p.finishedAt ?? time) - p.runStart;
    const laps = lapsToFly(this.track);
    const afterIndex = this.after(p.next);
    const afterStep = done ? -1 : afterIndex;
    const lapRunning = p.runStart !== undefined && time >= p.lapStart && !done;
    return {
      phase: p.phase,
      countdown: p.phase === 'countdown' ? Math.max(1, Math.ceil(p.goAt - time)) : 0,
      holdControls: p.phase === 'countdown',
      time: clock + p.penalties,
      lap: Math.min(p.completed + 1, laps || Infinity),
      laps,
      gate: this.counted.indexOf(p.next) + 1,
      gates: n,
      nextGate: done ? null : this.track.sequence[p.next].gate,
      afterGate: afterStep < 0 ? null : this.track.sequence[afterStep].gate,
      nextStep: done ? -1 : p.next,
      afterStep,
      missed: p.missedPending,
      lapTime: lapRunning ? time - p.lapStart + p.current.penalty : 0,
      lapClock: lapRunning ? time - p.lapStart : -1,
      lastLap: p.laps.length ? p.laps[p.laps.length - 1].time : null,
      bestLap: p.best?.time ?? null,
      delta: p.delta,
      penalties: p.penalties,
      position: this.standings().indexOf(id) + 1,
      pilots: this.pilots.size,
    };
  }

  private pilot(id: string): Pilot {
    const p = this.pilots.get(id);
    if (!p) throw new Error(`No pilot ${id} in the race`);
    return p;
  }

  /** The step to fly after step i: round to the first on a circuit, -1 after a one-way course's last. */
  private after(i: number): number {
    const k = this.counted.indexOf(i) + 1;
    return k < this.counted.length ? this.counted[k] : this.track.layout === 'circuit' ? 0 : -1;
  }

  /** A waypoint checkpoint on the way to the next gate, flown through: a crash now puts the aircraft back there. */
  private waypoint(p: Pilot, prev: Vec3, curr: Vec3) {
    const n = this.gates.length;
    for (let k = (p.next - 1 + n) % n; !this.counted.includes(k) && k !== p.lastPassed; k = (k - 1 + n) % n) {
      const c = this.cross(k, prev, curr, false);
      if (c?.result !== 'passed') continue;
      p.lastPassed = k;
      p.lastReversed = c.reversed;
      return;
    }
  }

  /** The first point the guide goes through after step i, where the course gives one: a waypoint, or a waypoint checkpoint. */
  private guideFrom(i: number): Vec3 | undefined {
    const k = this.track.layout === 'circuit' ? (i + 1) % this.gates.length : i + 1;
    const step = this.track.sequence[k];
    return step?.waypoints?.[0] ?? (step && !this.counted.includes(k) ? gateMiddle(this.gates[k]) : undefined);
  }

  private begin(p: Pilot, time: number) {
    if (this.track.start === 'standing') {
      p.phase = 'countdown';
      p.goAt = time + COUNTDOWN;
      p.runStart = p.goAt;
      p.lapStart = p.goAt;
    } else {
      p.phase = 'racing';
      p.goAt = time;
      this.emit({ type: 'go', id: p.id, time });
    }
  }

  /**
   * Crossing course step i in this move, and whether it was flown against the gate's heading.
   * A two-way step counts either way: along its heading first, else against it.
   */
  private cross(i: number, prev: Vec3, curr: Vec3, forgiving: boolean): (GateCrossing & { reversed: boolean }) | null {
    const step = this.track.sequence[i];
    const along = gateCrossing(prev, curr, this.gates[i], { forgiving, reverse: step.reverse });
    if (along || !step.twoWay) return along && { ...along, reversed: !!step.reverse };
    const against = gateCrossing(prev, curr, this.gates[i], { forgiving, reverse: true });
    return against && { ...against, reversed: true };
  }

  private pass(p: Pilot, i: number, tc: number, reversed: boolean) {
    p.missedPending = false;
    p.lastReversed = reversed;
    this.advance(p, i, tc, false);
  }

  /** A missed course step; returns whether the run moves on past it (not under mustPass). */
  private miss(p: Pilot, i: number, tc: number): boolean {
    const rule = p.started ? this.track.missedGate : 'mustPass'; // the first gate is always flown
    if (rule === 'mustPass') {
      if (!p.missedPending) this.emit({ type: 'missed', id: p.id, time: tc, step: i, gate: this.track.sequence[i].gate });
      p.missedPending = true;
      return false;
    }
    if (rule === 'penalty') {
      const s = this.track.penaltySeconds ?? 0;
      p.current.penalty += s;
      p.penalties += s;
    } else p.current.void = true;
    this.emit({ type: 'missed', id: p.id, time: tc, step: i, gate: this.track.sequence[i].gate });
    this.advance(p, i, tc, true);
    return true;
  }

  private advance(p: Pilot, i: number, tc: number, missed: boolean) {
    const n = this.gates.length;
    const circuit = this.track.layout === 'circuit';
    p.lastCrossing = tc;
    p.progress++;
    if (!missed) p.lastPassed = i;
    if (!missed) this.emit({ type: 'gate', id: p.id, time: tc, step: i, gate: this.track.sequence[i].gate });

    if (!p.started) {
      p.started = true;
      if (this.track.start === 'flying') {
        p.runStart = tc;
        p.lapStart = tc;
      }
      // On a circuit the first crossing of the start/finish opens lap 1; one-way, it is a split.
      if (!circuit) this.split(p, i, tc, missed);
      p.next = Math.max(0, this.after(0));
      if (!circuit && n === 1) this.endLap(p, tc);
      return;
    }
    if (circuit && i === 0) {
      this.endLap(p, tc);
      if (p.phase !== 'finished') p.next = this.after(0);
      return;
    }
    this.split(p, i, tc, missed);
    if (!circuit && i === n - 1) return this.endLap(p, tc);
    p.next = this.after(i);
  }

  private split(p: Pilot, i: number, tc: number, missed: boolean) {
    const s = tc - p.lapStart;
    if (!missed) p.current.splits[i] = s;
    const b = p.best?.splits[i];
    if (!missed && b !== undefined && Number.isFinite(b)) p.delta = s + p.current.penalty - b;
  }

  private endLap(p: Pilot, tc: number) {
    const lap = p.current;
    if (this.track.layout === 'circuit') lap.splits[0] = tc - p.lapStart;
    lap.time = tc - p.lapStart + lap.penalty;
    p.laps.push(lap);
    let best = false;
    if (!lap.void) {
      p.completed++;
      if (p.best) p.delta = lap.time - p.best.time;
      if (!p.best || lap.time < p.best.time) {
        p.best = lap;
        best = true;
      }
    }
    this.emit({ type: 'lap', id: p.id, time: tc, lap: p.laps.length, lapTime: lap.time, best });
    p.current = newLap(this.gates.length);
    p.lapStart = tc;
    const laps = lapsToFly(this.track);
    // One-way, the last gate ends the run even if a missed gate voided it (result: none).
    if (laps > 0 && (p.completed >= laps || this.track.layout === 'oneWay')) {
      p.phase = 'finished';
      p.finishedAt = tc;
      p.next = this.track.layout === 'circuit' ? 0 : this.gates.length - 1;
      this.emit({ type: 'finish', id: p.id, time: tc });
    }
  }

  private emit(e: RaceEvent) {
    for (const l of this.listeners) l(e);
  }
}
