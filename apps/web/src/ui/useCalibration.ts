import { computed, ref, shallowRef, type Ref } from 'vue';
import {
  CONTROL_NAMES, detectBinding, isCentred, updateRanges,
  type Binding, type Mapping, type Range,
} from '@f-light/core/input';

/** Steps: 0 off, 1 sweep, 2 rest, 3..6 one per control. */
export function useCalibration(raw: Readonly<Ref<number[]>>, onDone: (m: Mapping) => void) {
  const step = ref(0);
  const candidate = shallowRef<Binding | null>(null);
  const current = computed(() => CONTROL_NAMES[step.value - 3]);
  const offCentre = computed(() =>
    !!candidate.value && current.value !== 'throttle' && !isCentred(candidate.value));
  const canAdvance = computed(() => step.value < 3 || (!!candidate.value && !offCentre.value));
  let ranges: Range[] = [];
  let rest: number[] = [];
  let found: Partial<Mapping> = {};

  function start() { ranges = []; found = {}; candidate.value = null; step.value = 1; }
  function cancel() { step.value = 0; }

  function update() {
    if (!step.value) return;
    ranges = updateRanges(ranges, raw.value);
    if (step.value >= 3) {
      const used = Object.values(found).map((b) => b.channel);
      const b = detectBinding(rest, raw.value, ranges, used);
      const c = candidate.value;
      // Replace only on a real change, so the dialog does not re-render every frame.
      if (b && (!c || b.channel !== c.channel || b.sign !== c.sign || b.min !== c.min || b.max !== c.max)) {
        candidate.value = b;
      }
    }
  }

  function next() {
    if (!canAdvance.value) return;
    if (step.value === 1) step.value = 2;
    else if (step.value === 2) { rest = [...raw.value]; step.value = 3; }
    else if (candidate.value && current.value) {
      found[current.value] = candidate.value;
      candidate.value = null;
      if (step.value < 6) step.value++;
      else { step.value = 0; onDone(found as Mapping); }
    }
  }

  return { step, current, candidate, offCentre, canAdvance, start, cancel, next, update };
}
