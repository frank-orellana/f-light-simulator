// Assigning a switch or lever (AUX_CONTROLS) by moving it: from start, every channel's travel
// is recorded; Done, or a few seconds with no new travel, takes the one that moved furthest,
// skipping the channels in use. Used by the controls list and the guided calibration.
import { ref, shallowRef, watch, type Ref } from 'vue';
import {
  auxSteps, auxWay, detectAux, hatStepBinding, isHatRest, updateRanges, type AuxName, type Binding, type Range,
} from '@f-light/core/input';
import { useAutoNext } from './useCalibration';

/** A switch that holds a position (not a press action): it can be stepped by a button. */
/** Buttons can step it a position at a time: a switch, or a lever with notches (flaps). */
export const steppable = (name: AuxName) => auxSteps(name) > 0;

export function useAuxAssign(
  raw: Readonly<Ref<number[]>>,
  /** Channels taken by other controls, for the control being assigned. */
  used: (name: AuxName) => number[],
  onFound: (name: AuxName, binding: Binding) => void,
) {
  const assigning = ref<AuxName | null>(null);
  const candidate = shallowRef<Binding | null>(null);
  let rest: number[] = [];
  let ranges: Range[] = [];
  const { countdown, tick } = useAutoNext(() => done());

  watch(raw, (now) => {
    if (!assigning.value) return;
    ranges = updateRanges(ranges, now);
    const b = detectAux(rest, ranges, used(assigning.value));
    const c = candidate.value;
    // Replace only on a real change, so the screen does not re-render every frame.
    const changed = !!b && (!c || b.channel !== c.channel || b.min !== c.min || b.max !== c.max);
    if (changed) candidate.value = b;
    if (candidate.value) tick(changed);
  });

  function start(name: AuxName) {
    assigning.value = name;
    rest = [...raw.value];
    ranges = [];
    candidate.value = null;
  }
  function done() {
    const name = assigning.value, b = candidate.value;
    assigning.value = null;
    candidate.value = null;
    if (!name || !b) return;
    // A button: travels 0..1 and is let go again by now. It steps a switch on each press,
    // or the switch would only hold its position while pressed.
    const button = b.min === 0 && b.max === 1 && (raw.value[b.channel] ?? 0) === b.rest;
    // A hat for a control of one of its ways (look around): read that way of it.
    const way = auxWay(name);
    if (way && isHatRest(b.rest)) { onFound(name, { channel: b.channel, rest: b.rest, min: -1, max: 1, sign: 1, hat: way }); return; }
    // A hat for a switch: the direction pressed steps it (its lowest reading: let go reads above).
    const hatStep = steppable(name) && isHatRest(b.rest) ? hatStepBinding(b.channel, b.rest, b.min) : null;
    if (hatStep) { onFound(name, hatStep); return; }
    onFound(name, steppable(name) && button ? { ...b, step: true } : b);
  }
  function cancel() { assigning.value = null; candidate.value = null; }

  return { assigning, candidate, countdown, start, done, cancel };
}
