// Assigning one stick control (Power, Yaw, Pitch, Roll) by moving it, in the controls list.
// The player moves it the way the guided calibration asks (full power, right, back, right)
// and lets go, or holds it there for a few seconds. An input that moves one way only (a
// button, a pedal) asks for the other way next, as two inputs. Then the player confirms
// what was found (Use it) or tries again. See docs/CONTROLLERS.md, Setup flow.
import { ref, shallowRef, watch, type Ref } from 'vue';
import {
  detectBinding, followBinding, mirrorHalf, updateRanges,
  type Binding, type ControlName, type Range,
} from '@f-light/core/input';
import { useAutoNext, useSmoothInputs } from './useCalibration';

export function useStickAssign(
  raw: Readonly<Ref<number[]>>,
  axes: () => number,
  /** Channels and hat axes ("9x") other controls already use, for the control being assigned. */
  used: (name: ControlName) => { channels: number[]; hats: string[] },
) {
  const assigning = ref<ControlName | null>(null);
  /** The input moving now, while the player still moves it. */
  const candidate = shallowRef<Binding | null>(null);
  /** The first way of a control on two one-way inputs. */
  const half = shallowRef<Binding | null>(null);
  /** What was found, waiting for Use it or Try again. */
  const found = shallowRef<Binding | null>(null);
  /** An input moved that another control uses: not taken, and the player is told why. */
  const busy = shallowRef<Binding | null>(null);
  let rest: number[] = [];
  let ranges: Range[] = [];
  const { see, needsOtherWay } = useSmoothInputs();
  const { tick } = useAutoNext(() => take());

  watch(raw, (now) => {
    const name = assigning.value;
    if (!name || found.value) return;
    see(now);
    ranges = updateRanges(ranges, now);
    const { channels, hats } = used(name);
    const c = candidate.value;
    const b = followBinding(c, rest, now, ranges, half.value ? [...channels, half.value.channel] : channels, hats);
    if (!b) {
      if (c) { take(); return; } // let go: take what moved
      const other = detectBinding(rest, now, ranges, []);
      if (other && (other.channel !== busy.value?.channel || other.hat !== busy.value.hat)) busy.value = other;
      return;
    }
    busy.value = null;
    const changed = !c || b.channel !== c.channel || b.sign !== c.sign || b.hat !== c.hat || b.min !== c.min || b.max !== c.max;
    if (changed) candidate.value = b;
    tick(changed); // or held still: power stays where it is left
  });

  /** The candidate becomes the first way, or what was found. */
  function take() {
    let b = candidate.value;
    candidate.value = null;
    if (!b || !assigning.value) return;
    if (b.channel < axes()) b = mirrorHalf(b);
    if (half.value) found.value = { ...half.value, opposite: b };
    else if (needsOtherWay(assigning.value, b, axes())) half.value = b;
    else found.value = b;
  }

  function start(name: ControlName) {
    assigning.value = name;
    rest = [...raw.value];
    ranges = updateRanges([], rest); // from where it rests: a press may be the first change seen
    candidate.value = half.value = found.value = busy.value = null;
  }
  /** The binding to use, and the assigning over. */
  function accept(): Binding | null {
    const b = found.value;
    cancel();
    return b;
  }
  function cancel() {
    assigning.value = null;
    candidate.value = half.value = found.value = busy.value = null;
  }

  return { assigning, candidate, half, found, busy, start, accept, cancel };
}
