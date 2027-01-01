<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { MissionSnapshot } from '@f-light/core/mission/runner';
import { t } from '../i18n';
import { raceTime } from './raceTime';
import { vWindow } from './windows';

const props = defineProps<{
  missionId: string;
  snapshot: MissionSnapshot;
}>();
const emit = defineEmits<{ again: []; menu: [] }>();

const again = ref<HTMLButtonElement>();
onMounted(() => again.value?.focus({ preventScroll: true })); // it would open scrolled down to the button
const title = computed(() => t.missions[props.missionId as keyof typeof t.missions]?.name ?? props.missionId);
const won = computed(() => props.snapshot.phase === 'complete');
const reasonText = computed(() => (props.snapshot.reason ? t.mission.reasons[props.snapshot.reason] : ''));
</script>

<template>
  <div class="backdrop" role="dialog" v-window aria-labelledby="mission-done">
    <div class="card">
      <header class="head">
        <p class="name">{{ title }}</p>
        <h2 id="mission-done" :class="won ? 'won' : 'lost'">
          {{ won ? t.mission.complete : t.mission.failed }}
        </h2>
      </header>
      <div class="hero" :class="won ? 'good' : 'lost'">
        <p class="label">{{ t.mission.time }}</p>
        <p class="big">{{ raceTime(snapshot.time) }}</p>
        <p v-if="reasonText" class="reason">{{ reasonText }}</p>
      </div>
      <div class="buttons">
        <button ref="again" class="primary" @click="emit('again')">{{ t.mission.again }}</button>
        <button @click="emit('menu')">{{ t.mission.menu }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./resultCard.css"></style>
<style scoped>
h2.won { color: #7ef09a; }
h2.lost { color: #ff8080; }
.hero.lost { border-color: #7d3636; background: linear-gradient(180deg, #2a1618, #191820); }
.reason { margin-top: 4px; font-size: 14px; color: #ffb8b0; }
</style>
