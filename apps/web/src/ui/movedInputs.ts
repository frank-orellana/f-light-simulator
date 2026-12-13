// Inputs being used right now, for highlighting them in the controller setup: a raw channel
// counts as moved for a moment after it changes, and the controls it drives with it.
import { computed, type ComputedRef } from 'vue';
import { controlsByChannel, type InputName, type Mapping } from '@f-light/core/input';
import { raw } from './live';

/** How long an input stays highlighted after it last changed, in ms. */
const FLASH_MS = 600;
/** How far a channel must move from where it was last seen moving (its range is -1..1). */
const MOVE = 0.04;

export interface MovedInputs {
  /** Raw channels (axes, then buttons) that moved in the last moment. */
  channels: ComputedRef<Set<number>>;
  /** The controls those channels drive in this mapping. */
  controls: ComputedRef<Set<InputName>>;
}

export function useMovedInputs(mapping: () => Mapping): MovedInputs {
  // Where each channel was when it last counted as moving, and when that was. A slow axis
  // still counts: it is measured from there, not from the frame before.
  const at: number[] = [];
  const when: number[] = [];
  const channels = computed(() => {
    const now = performance.now();
    const out = new Set<number>();
    raw.value.forEach((v, i) => {
      if (at[i] === undefined) at[i] = v; // the first reading is where it rests
      else if (Math.abs(v - at[i]) > MOVE) { at[i] = v; when[i] = now; }
      if (when[i] !== undefined && now - when[i] < FLASH_MS) out.add(i);
    });
    return out;
  });
  const byChannel = computed(() => controlsByChannel(mapping()));
  const controls = computed(() => {
    const out = new Set<InputName>();
    for (const c of channels.value) for (const name of byChannel.value.get(c) ?? []) out.add(name);
    return out;
  });
  return { channels, controls };
}
