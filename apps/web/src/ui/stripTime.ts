// The time a note in the strip along the bottom (BottomStrip.vue) stays before it goes by itself.
import { getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue';

const TICK_MS = 100;
/** The most one tick counts, ms: a page that stood still showed nothing meanwhile. */
const LONGEST_TICK_MS = 250;

export interface StripTime { seconds: Readonly<Ref<number>>; left: Readonly<Ref<number>> }

/**
 * note: what is told and for how long; another key, or none in between, starts a full time. counts: it can be seen and
 * nobody is busy with it, asked each tick; else the time stands still. timeUp: it is over, once.
 */
export function useStripTime(note: () => { key: string; seconds: number } | undefined, counts: () => boolean, timeUp: () => void): StripTime {
  const seconds = ref(0), left = ref(0);
  let timer: ReturnType<typeof setInterval> | undefined, last = 0;
  function tick() {
    const now = Date.now(), passed = Math.min(Math.max(now - last, 0), LONGEST_TICK_MS);
    last = now;
    if (!counts()) return;
    left.value = Math.max(0, left.value - passed / 1000);
    if (left.value > 0.001) return;
    clearInterval(timer);
    timeUp();
  }
  watch(() => { const n = note(); return n && `${n.seconds} ${n.key}`; }, () => {
    clearInterval(timer);
    const n = note();
    if (!n) return;
    seconds.value = left.value = n.seconds;
    last = Date.now();
    timer = setInterval(tick, TICK_MS);
  }, { immediate: true });
  if (getCurrentScope()) onScopeDispose(() => clearInterval(timer));
  return { seconds, left };
}
