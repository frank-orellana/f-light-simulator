// Assigning a switch or lever (AUX_CONTROLS) by moving it: from start, every channel's travel
// is recorded; Done, or a few seconds with no new travel, takes the one that moved furthest,
// skipping the channels in use. One that works both ways from its middle (look around, trim) is
// moved the way asked, as the sticks are; an input that gives one way only (a button, such as
// one side of a d-pad) asks for the other way next. Used by the controls list and the guided
// calibration.
import { ref, shallowRef, watch, type Ref } from 'vue';
import {
  auxSteps, detectAux, followBinding, hatStepBinding, isCentred, isCentredAux, isHatRest, isHoldAux, mirrorHalf, updateRanges,
  type AuxName, type Binding, type Range,
} from '@f-light/core/input';
import { useAutoNext, useBusyInput } from './useCalibration';
import { listensToPad } from './windows.ts';

/** Buttons can step it a position at a time: a switch, or a lever with notches (flaps). */
export const steppable = (name: AuxName) => auxSteps(name) > 0;

/** A switch's binding without the ways it is used, to set one of them. */
export function plain(b: Binding): Binding {
  const { step: _s, opposite: _o, each: _e, none: _n, positions: _p, ...rest } = b;
  return rest;
}
/** A control on one button with a second one for its other way: stepping it back, or pushing a
 *  centred lever the other way (no stepping). */
export const withOtherButton = (first: Binding, b: Binding, step: boolean): Binding => ({
  ...plain(first), ...(step ? { step: true } : {}),
  opposite: { channel: b.channel, rest: b.rest, min: b.min, max: b.max, sign: b.sign, ...(b.hat ? { hat: b.hat } : {}) },
});

export function useAuxAssign(
  raw: Readonly<Ref<number[]>>,
  /** Inputs taken by other controls, for the control being assigned (core inputsTaken). */
  used: (name: AuxName) => { channels: number[]; hats: string[] },
  axes: () => number,
  onFound: (name: AuxName, binding: Binding) => void,
) {
  const assigning = ref<AuxName | null>(null);
  const candidate = shallowRef<Binding | null>(null);
  /** The first way of a control that works both ways, on an input that gives one only. */
  const half = shallowRef<Binding | null>(null);
  const { busy, reset: resetBusy, look } = useBusyInput();
  listensToPad(() => !!assigning.value);
  let rest: number[] = [];
  let ranges: Range[] = [];
  let single = false;
  const { countdown, tick } = useAutoNext(() => done());

  watch(raw, (now) => {
    if (!assigning.value) return;
    ranges = updateRanges(ranges, now);
    const { channels, hats } = used(assigning.value);
    const c = candidate.value;
    const b = isCentredAux(assigning.value)
      ? followBinding(c, rest, now, ranges, half.value ? [...channels, half.value.channel] : channels, hats)
      : detectAux(rest, ranges, [...channels, ...hats.map((h) => parseInt(h))]);
    if (!b && c && asksOtherWay(c)) { done(); return; } // let go: now the other way
    // Replace only on a real change, so the screen does not re-render every frame.
    const changed = !!b && (!c || b.channel !== c.channel || b.min !== c.min || b.max !== c.max);
    if (changed) candidate.value = b;
    if (candidate.value) { busy.value = null; tick(changed); return; }
    look(now, ranges);
  });

  /** An axis seen one way only has the other way too. */
  const whole = (b: Binding) => (b.channel < axes() ? mirrorHalf(b) : b);
  const asksOtherWay = (b: Binding) => !single && !!assigning.value && isCentredAux(assigning.value) && !half.value && !isCentred(whole(b));

  /** oneWay: only one way is asked, such as the other way of a control already on a button.
   *  resting: where the inputs rest, when some may still be on their way back. */
  function start(name: AuxName, oneWay = false, resting?: number[]) {
    single = oneWay;
    assigning.value = name;
    rest = [...raw.value];
    ranges = updateRanges([], rest); // from where it rests: a press may be the first change seen
    candidate.value = half.value = null;
    resetBusy(resting?.length ? resting : rest, rest);
  }
  /** Takes what was found. With only the first way found, that one alone. */
  function done() {
    const name = assigning.value, b = candidate.value, first = half.value;
    candidate.value = null;
    if (name && b && asksOtherWay(b)) { half.value = b; return; }
    assigning.value = half.value = null;
    if (!name || !(b ?? first)) return;
    if (isCentredAux(name)) {
      onFound(name, !b ? first! : first ? { ...first, opposite: b } : whole(b));
      return;
    }
    if (!b) return;
    // A button: travels 0..1 and is let go again by now. It steps a switch on each press,
    // or the switch would only hold its position while pressed (which is right for rescue).
    const button = b.min === 0 && b.max === 1 && (raw.value[b.channel] ?? 0) === b.rest;
    // A hat for a switch: the direction pressed steps it (its lowest reading: let go reads above).
    const hatStep = steppable(name) && isHatRest(b.rest) ? hatStepBinding(b.channel, b.rest, b.min) : null;
    if (hatStep) { onFound(name, hatStep); return; }
    onFound(name, steppable(name) && !isHoldAux(name) && button ? { ...b, step: true } : b);
  }
  function cancel() { assigning.value = candidate.value = half.value = busy.value = null; }

  return { assigning, candidate, half, busy, countdown, start, done, cancel };
}
