<script setup lang="ts">
// A finished race (docs/RACING.md, "Web"): total time, each lap with the best marked, and
// Race again (focused, so a controller's confirm button or Enter starts it) or the track list,
// and one racing tip.
import { computed, onMounted, ref } from 'vue';
import type { RaceRecord } from '@f-light/core/progress';
import type { LapRecord } from '@f-light/core/race/runner';
import { t } from '../i18n';
import { raceTime } from './raceTime';
import { nextTip } from './raceTips';
import { vWindow } from './windows';

const props = defineProps<{
  track: string;
  laps: readonly LapRecord[];
  /** Total time; undefined when the run did not count (a one-way run with a missed gate). */
  result: number | undefined;
  best: LapRecord | undefined;
  /** Stored personal bests (after this run), and what this run beat. */
  pb?: RaceRecord;
  newBest: { lap: boolean; time: boolean };
}>();
const emit = defineEmits<{ again: []; menu: [] }>();

const again = ref<HTMLButtonElement>();
onMounted(() => again.value?.focus({ preventScroll: true })); // it would open scrolled down to the button
const showLaps = computed(() => props.laps.length > 1);
/** One tip for first-time racers per results card, a different one each race. */
const tip = nextTip(t.race.tips.length);
</script>

<template>
  <div class="backdrop" role="dialog" v-window aria-labelledby="race-done">
    <div class="card" :class="{ wide: showLaps }">
      <header class="head">
        <p class="name">{{ track }}</p>
        <h2 id="race-done">{{ t.race.finished }}</h2>
      </header>
      <div class="hero" :class="{ good: newBest.time || newBest.lap, short: result === undefined }">
        <template v-if="result !== undefined">
          <p class="label">{{ t.race.total }}</p>
          <p class="big">{{ raceTime(result) }}</p>
        </template>
        <p v-else class="void">{{ t.race.notCounted }}</p>
        <p v-if="newBest.time || newBest.lap" class="new-best">{{ newBest.time ? t.race.newBest : t.race.newBestLap }}</p>
        <p v-if="pb && (pb.bestTime !== undefined || pb.bestLap !== undefined)" class="pb-row">
          <span>{{ t.race.personalBest }}</span>
          <template v-if="pb.bestTime !== undefined"><b>{{ raceTime(pb.bestTime) }}</b></template>
          <template v-if="pb.bestLap !== undefined">
            <span class="sep">·</span>
            <span>{{ t.race.bestLap }}</span>
            <b>{{ raceTime(pb.bestLap) }}</b>
          </template>
        </p>
      </div>
      <section v-if="showLaps" class="side lap-list">
        <h3>{{ t.race.lapsTitle }}</h3>
        <ol class="rows laps">
          <li v-for="(lap, i) in laps" :key="i" :class="{ best: lap === best, void: lap.void }">
            <span>{{ t.race.lapRow(i + 1) }}</span>
            <span v-if="lap.void" class="tag">{{ t.race.voidLap }}</span>
            <span v-else-if="lap === best" class="tag">{{ t.race.bestLap }}</span>
            <b>{{ raceTime(lap.time) }}</b>
          </li>
        </ol>
      </section>
      <p v-if="tip >= 0" class="tip"><b>{{ t.race.tipTitle }}:</b> {{ t.race.tips[tip] }}</p>
      <div class="buttons">
        <button ref="again" class="primary" @click="emit('again')">{{ t.race.again }}</button>
        <button @click="emit('menu')">{{ t.race.menu }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./resultCard.css"></style>
<style scoped>
h3 { flex: none; margin: 2px 0 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: #8fa6ba; }
.void { color: #ffb36b; font-weight: 600; }
.pb-row {
  display: flex; flex-wrap: wrap; justify-content: center; gap: 5px; margin-top: 4px;
  font-size: 13px; color: #a9bac9;
}
.pb-row b { color: #eef3f7; }
.sep { opacity: 0.5; }
.lap-list { display: flex; flex-direction: column; gap: 10px; }
.laps li.best { background: #173a28; border: 1px solid #2d6b47; }
.laps li.void { opacity: 0.6; }
.tip { padding: 8px 10px; border-radius: 8px; background: #17222e; color: #cfdbe6; font-size: 13px; }
.tip b { color: #ffb36b; }
.void .tag { background: #ffb36b1f; color: #ffb36b; }
@media (max-height: 520px) and (min-width: 560px) {
  .wide .lap-list { gap: 6px; }
  .wide .laps { min-height: 0; overflow: auto; }
  .wide .tip { align-self: start; }
}
@media (max-height: 380px) and (min-width: 560px) { .wide .tip { display: none; } }
</style>
