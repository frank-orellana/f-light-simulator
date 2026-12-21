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
onMounted(() => again.value?.focus());
const showLaps = computed(() => props.laps.length > 1);
/** One tip for first-time racers per results card, a different one each race. */
const tip = nextTip(t.race.tips.length);
</script>

<template>
  <div class="backdrop" role="dialog" aria-modal="true" aria-labelledby="race-done">
    <div class="card">
      <header class="head">
        <p class="track">{{ track }}</p>
        <h2 id="race-done">{{ t.race.finished }}</h2>
      </header>
      <div class="hero" :class="{ pb: newBest.time || newBest.lap, invalid: result === undefined }">
        <template v-if="result !== undefined">
          <p class="label">{{ t.race.total }}</p>
          <p class="total">{{ raceTime(result) }}</p>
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
      <template v-if="showLaps">
        <h3>{{ t.race.lapsTitle }}</h3>
        <ol class="laps">
          <li v-for="(lap, i) in laps" :key="i" :class="{ best: lap === best, void: lap.void }">
            <span>{{ t.race.lapRow(i + 1) }}</span>
            <span v-if="lap.void" class="tag">{{ t.race.voidLap }}</span>
            <span v-else-if="lap === best" class="tag">{{ t.race.bestLap }}</span>
            <b>{{ raceTime(lap.time) }}</b>
          </li>
        </ol>
      </template>
      <p v-if="tip >= 0" class="tip"><b>{{ t.race.tipTitle }}:</b> {{ t.race.tips[tip] }}</p>
      <div class="buttons">
        <button ref="again" class="primary" @click="emit('again')">{{ t.race.again }}</button>
        <button @click="emit('menu')">{{ t.race.menu }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed; inset: 0; z-index: 8; display: flex; align-items: center; justify-content: center;
  padding: 16px; background: #000b; font: 15px/1.4 system-ui, sans-serif; color: #eef3f7;
}
.card {
  display: flex; flex-direction: column; gap: 10px; width: min(400px, 100%); max-height: 100%; overflow: auto;
  box-sizing: border-box; padding: 20px; border-radius: 16px; background: #101923; border: 1px solid #2c3d4e;
  box-shadow: 0 14px 40px #000a; font-variant-numeric: tabular-nums;
}
.head { text-align: center; }
h2 { margin: 2px 0 0; font-size: 24px; letter-spacing: 0.01em; }
h3 { margin: 2px 0 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: #8fa6ba; }
p { margin: 0; }
.track { font-size: 13px; color: #8fa6ba; font-weight: 600; }
.label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8fa6ba; }
.hero {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 14px 12px; border-radius: 12px; background: #162230; border: 1px solid #253647; text-align: center;
}
.hero.pb { border-color: #3c8f5e; background: linear-gradient(180deg, #162a24, #14212c); }
.hero.invalid { border-color: #6b4326; }
.total { font-size: 42px; font-weight: 800; line-height: 1.1; letter-spacing: 0.01em; }
.void { color: #ffb36b; font-weight: 600; }
.new-best {
  margin-top: 2px; padding: 2px 10px; border-radius: 99px;
  background: #6be39a22; border: 1px solid #6be39a66; color: #7ef09a; font-weight: 700; font-size: 13px;
}
.pb-row {
  display: flex; flex-wrap: wrap; justify-content: center; gap: 5px; margin-top: 4px;
  font-size: 13px; color: #a9bac9;
}
.pb-row b { color: #eef3f7; }
.sep { opacity: 0.5; }
.laps { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.laps li { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-radius: 8px; background: #17222e; }
.laps li b { margin-left: auto; }
.laps li.best { background: #173a28; border: 1px solid #2d6b47; }
.laps li.void { opacity: 0.6; }
.tip { padding: 8px 10px; border-radius: 8px; background: #17222e; color: #cfdbe6; font-size: 13px; }
.tip b { color: #ffb36b; }
.tag { padding: 1px 7px; border-radius: 99px; background: #6be39a1f; font-size: 11px; font-weight: 600; color: #8be3a1; }
.void .tag { background: #ffb36b1f; color: #ffb36b; }
.buttons { display: flex; gap: 8px; margin-top: 4px; }
button {
  flex: 1; min-height: 44px; font: inherit; font-weight: 600; color: inherit; cursor: pointer;
  border: 1px solid #2c3d4e; background: #17222e; border-radius: 10px;
}
button.primary { background: #ff8a3d; color: #1a0d02; border-color: #ff8a3d; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
</style>
