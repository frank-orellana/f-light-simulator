import { computed, ref, shallowRef, type Ref } from 'vue';
import {
  CONTROL_NAMES, detectBinding, isCentred, updateRanges,
  type Binding, type Mapping, type Range,
} from '@f-light/core/input';

/** Seconds an input stays detected, unchanged, before moving on by itself. */
const AUTO_NEXT = 4;

/** Moves on by itself once a detected input has stayed the same for AUTO_NEXT seconds. */
export function useAutoNext(onDue: () => void) {
  /** Whole seconds left, shown while an input is detected. */
  const countdown = ref(AUTO_NEXT);
  let since = 0; // when the detected input last changed, in ms
  /** Each frame while an input is detected; changed: it differs from the last frame's. */
  function tick(changed: boolean) {
    const now = performance.now();
    if (changed) since = now;
    const left = Math.ceil(AUTO_NEXT - (now - since) / 1000);
    if (left <= 0) onDue();
    else if (left !== countdown.value) countdown.value = left;
  }
  return { countdown, tick };
}

/** Steps: 0 off, 1 sweep, 2 rest, 3..6 one per control. */
export function useCalibration(raw: Readonly<Ref<number[]>>, onDone: (m: Mapping) => void) {
  const step = ref(0);
  const candidate = shallowRef<Binding | null>(null);
  /** A centred control's input that moves one way only (a button, a pedal): its first half,
   *  kept while the player shows the input for the other way. */
  const half = shallowRef<Binding | null>(null);
  const current = computed(() => CONTROL_NAMES[step.value - 3]);
  /** The input found rests at one end: it gives one way only, so the other way is asked next. */
  const oneWay = computed(() =>
    !half.value && !!candidate.value && current.value !== 'throttle' && !isCentred(candidate.value));
  const { countdown, tick } = useAutoNext(() => next());
  const canAdvance = computed(() => step.value < 3 || !!candidate.value);
  let ranges: Range[] = [];
  let rest: number[] = [];
  let found: Partial<Mapping> = {};

  function start() { ranges = []; found = {}; candidate.value = half.value = null; step.value = 1; }
  function cancel() { step.value = 0; }

  function update() {
    if (!step.value) return;
    ranges = updateRanges(ranges, raw.value);
    if (step.value >= 3) {
      const taken = Object.values(found);
      // A hat switch's channel stays free for its other axis.
      const used = taken.filter((b) => !b.hat).flatMap((b) => (b.opposite ? [b.channel, b.opposite.channel] : [b.channel]));
      if (half.value) used.push(half.value.channel);
      const hats = taken.filter((b) => b.hat).map((b) => b.channel + b.hat!);
      const b = detectBinding(rest, raw.value, ranges, used, hats);
      const c = candidate.value;
      // Replace only on a real change, so the dialog does not re-render every frame.
      const changed = !!b && (!c || b.channel !== c.channel || b.sign !== c.sign || b.hat !== c.hat || b.min !== c.min || b.max !== c.max);
      if (changed) candidate.value = b;
      if (candidate.value) tick(changed);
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
      found[current.value] = half.value ? { ...half.value, opposite: candidate.value } : candidate.value;
      candidate.value = half.value = null;
      if (step.value < 6) step.value++;
      else { step.value = 0; onDone(found as Mapping); }
    }
  }

  /** One step back: the first way of a split control, else the control before (asked again),
   *  else the step before. False on the first step: there is nothing before it. */
  function back(): boolean {
    candidate.value = null;
    if (half.value) half.value = null;
    else if (step.value > 3) delete found[CONTROL_NAMES[--step.value - 3]];
    else if (step.value > 1) step.value--;
    else return false;
    return true;
  }

  return { step, current, candidate, half, oneWay, canAdvance, countdown, start, cancel, next, back, update };
}
