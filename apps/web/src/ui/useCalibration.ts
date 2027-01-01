import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import {
  CONTROL_NAMES, detectBinding, followBinding, invertBinding, isCentred, mirrorHalf, updateRanges,
  type Binding, type ControlName, type Mapping, type Range,
} from '@f-light/core/input';
import { listensToPad } from './windows.ts';

/** Seconds an input stays detected, unchanged, before moving on by itself. */
export const AUTO_NEXT = 3;
/** The full-range step moves on by itself once this many inputs travelled half their range
 *  or more (-1..1), and then nothing travelled further for AUTO_NEXT seconds. */
const SWEPT_INPUTS = 3;
/** The longest a frame counts as holding still, in seconds. What was done with the input during a
 *  longer one (the game loading, another tab) was not seen: a trigger half pulled would be taken as all of it. */
const LONGEST_HELD = 0.25;

/** The inputs seen part way: a trigger or a lever, not a button, which is on or off. */
export function useSmoothInputs() {
  const smooth = shallowRef<ReadonlySet<number>>(new Set());
  const see = (raw: number[]) => raw.forEach((v, i) => {
    if (v > 0.05 && v < 0.95 && !smooth.value.has(i)) smooth.value = new Set([...smooth.value, i]);
  });
  /** This input moves the control one way only, so the other way is asked for next: a button or a
   *  pedal. Power needs one way only, unless it is on a button, which holds no power by itself. */
  const needsOtherWay = (name: ControlName, b: Binding, axes: number) =>
    (name === 'throttle' ? !b.hat && b.channel >= axes && !smooth.value.has(b.channel) : !isCentred(b));
  return { see, needsOtherWay };
}

/** An input moved that another control uses: not taken, and the player is told why. One still away
 *  from rest when asked (a stick on its way back from the step before) counts once it has been back. */
export function useBusyInput() {
  const busy = shallowRef<Binding | null>(null);
  let rest: number[] = [];
  const back = new Set<number>();
  const settle = (now: number[]) => now.forEach((v, i) => { if (Math.abs(v - rest[i]) < 0.15) back.add(i); });
  /** Asked now, with the inputs at now (a press may be the next thing seen). */
  function reset(resting: number[], now: number[]) { rest = resting; back.clear(); settle(now); busy.value = null; }
  /** Each frame while no free input is found. */
  function look(now: number[], ranges: Range[]) {
    settle(now);
    const other = detectBinding(rest, now, ranges, now.map((_, i) => i).filter((i) => !back.has(i)));
    if (other && (other.channel !== busy.value?.channel || other.hat !== busy.value.hat)) busy.value = other;
  }
  return { busy, reset, look };
}

/** Moves on by itself once a detected input has stayed the same for AUTO_NEXT seconds. */
export function useAutoNext(onDue: () => void) {
  /** Whole seconds left, shown while an input is detected. */
  const countdown = ref(AUTO_NEXT);
  /** The player asked to stay: it waits for Next. */
  const stopped = ref(false);
  let held = 0; // seconds the detected input was seen unchanged
  let last = 0; // the frame before, in ms
  /** Each frame while an input is detected; changed: it differs from the last frame's. */
  function tick(changed: boolean) {
    if (stopped.value) return;
    const now = performance.now();
    held = changed ? 0 : held + Math.min(LONGEST_HELD, (now - last) / 1000);
    last = now;
    const left = Math.ceil(AUTO_NEXT - held);
    if (left <= 0) onDue();
    else if (left !== countdown.value) countdown.value = left;
  }
  return { countdown, tick, stopped };
}

/** Steps: 0 off, 1 sweep, 2 rest, 3..6 one per control. */
export function useCalibration(
  raw: Readonly<Ref<number[]>>, axes: () => number, onDone: (m: Mapping) => void,
) {
  const step = ref(0);
  listensToPad(() => step.value > 0);
  const candidate = shallowRef<Binding | null>(null);
  /** A centred control's input that moves one way only (a button, a pedal): its first half,
   *  kept while the player shows the input for the other way. */
  const half = shallowRef<Binding | null>(null);
  const current = computed(() => CONTROL_NAMES[step.value - 3]);
  const { see, needsOtherWay } = useSmoothInputs();
  /** The input found rests at one end: it gives one way only, so the other way is asked next. */
  const oneWay = computed(() =>
    !half.value && !!candidate.value && needsOtherWay(current.value, candidate.value, axes()));
  const { countdown, tick, stopped } = useAutoNext(() => next());
  const canAdvance = computed(() => step.value < 3 || !!candidate.value);
  const { busy, reset: resetBusy, look } = useBusyInput();
  watch(step, () => resetBusy(rest, raw.value), { flush: 'sync' });
  let ranges: Range[] = [];
  let rest: number[] = [];
  let movedFrom = 0; // where the input found last was, to notice it still moving
  let sweptTotal = 0; // all channels' travel so far, to notice the sweep going on
  /** Enough inputs went all the way in the full-range step: it moves on once they rest. */
  const swept = ref(false);
  /** The controls found so far, shown live while the rest are asked for. */
  const found = shallowRef<Partial<Mapping>>({});

  function start() { ranges = []; sweptTotal = 0; swept.value = false; found.value = {}; candidate.value = half.value = null; step.value = 1; }
  function cancel() { step.value = 0; }

  function update() {
    if (!step.value) return;
    see(raw.value);
    ranges = updateRanges(ranges, raw.value);
    if (step.value === 1) {
      const total = ranges.reduce((sum, r) => sum + Math.min(2, r.max - r.min), 0);
      const changed = total > sweptTotal + 0.02;
      if (changed) sweptTotal = total;
      swept.value = ranges.filter((r) => r.max - r.min >= 1).length >= SWEPT_INPUTS;
      if (swept.value) tick(changed);
    }
    if (step.value >= 3) {
      const taken = Object.values(found.value);
      // A hat switch's channel stays free for its other axis.
      const used = taken.filter((b) => !b.hat).flatMap((b) => (b.opposite ? [b.channel, b.opposite.channel] : [b.channel]));
      if (half.value) used.push(half.value.channel);
      const hats = taken.filter((b) => b.hat).map((b) => b.channel + b.hat!);
      const c = candidate.value;
      let b = followBinding(c, rest, raw.value, ranges, used, hats);
      if (b && b.channel < axes()) b = mirrorHalf(b); // a stick the full-range step saw go one way only
      // Replace only on a real change, so the dialog does not re-render every frame.
      const changed = !!b && (!c || b.channel !== c.channel || b.sign !== c.sign || b.hat !== c.hat || b.min !== c.min || b.max !== c.max);
      if (changed) candidate.value = b;
      if (!candidate.value) { look(raw.value, ranges); return; }
      busy.value = null;
      // Still moving it, to see that the picture follows: no hurry.
      const at = raw.value[candidate.value.channel];
      const moving = Math.abs(at - movedFrom) > 0.05;
      if (moving) movedFrom = at;
      tick(changed || moving);
    }
  }

  function next() {
    if (!canAdvance.value) return;
    if (step.value === 1) step.value = 2;
    else if (step.value === 2) { rest = [...raw.value]; step.value = 3; }
    else if (oneWay.value) {
      half.value = candidate.value;
      candidate.value = null;
    } else if (candidate.value && current.value) {
      found.value = { ...found.value, [current.value]: half.value ? { ...half.value, opposite: candidate.value } : candidate.value };
      candidate.value = half.value = null;
      if (step.value < 6) step.value++;
      else { step.value = 0; onDone(found.value); }
    }
  }

  /** Another choice for the input found (what a stick's middle means): the countdown starts over. */
  function change(b: Binding) { candidate.value = b; tick(true); }

  /** The input found works the wrong way round: its other way, or its two inputs swapped. */
  function flip() {
    const b = candidate.value;
    if (!b || oneWay.value) return;
    tick(true);
    if (half.value) { candidate.value = half.value; half.value = b; } else candidate.value = invertBinding(b);
  }

  /** One step back: the first way of a split control, else the control before (asked again),
   *  else the step before. False on the first step: there is nothing before it. */
  function back(): boolean {
    candidate.value = null;
    if (half.value) half.value = null;
    else if (step.value > 3) { const { [CONTROL_NAMES[--step.value - 3]]: _, ...kept } = found.value; found.value = kept; }
    else if (step.value > 1) {
      // Back to the full range: swept again from the start, or it would move on at once.
      if (--step.value === 1) { ranges = []; sweptTotal = 0; swept.value = false; }
    }
    else return false;
    return true;
  }

  /** The controller has no input for the control asked now: on to the next, leaving it unbound
   *  (keys or touch cover it). */
  function skip() {
    if (step.value < 3) return;
    candidate.value = half.value = null;
    if (step.value < 2 + CONTROL_NAMES.length) step.value++;
    else { step.value = 0; onDone(found.value); }
  }

  /** After the last control: back to it, asked again (the sweep and rest are kept). */
  function reopen() {
    const last = CONTROL_NAMES[CONTROL_NAMES.length - 1];
    const { [last]: _, ...kept } = found.value;
    found.value = kept;
    candidate.value = half.value = null;
    step.value = 2 + CONTROL_NAMES.length;
  }

  /** Where every input rests, as read in the rest step; empty before it. */
  const resting = () => rest;

  return { stopped, busy, resting, step, current, candidate, half, oneWay, found, swept, canAdvance, countdown, start, cancel, next, change, flip, back, reopen, skip, update };
}
