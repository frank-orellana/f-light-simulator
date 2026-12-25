<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { MissionSnapshot } from '@f-light/core/mission/runner';
import { t } from '../i18n';
import { raceTime } from './raceTime';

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
  <div class="backdrop" role="dialog" aria-modal="true" aria-labelledby="mission-done">
    <div class="card">
      <header class="head">
        <p class="name">{{ title }}</p>
        <h2 id="mission-done" :class="won ? 'won' : 'lost'">
          {{ won ? t.mission.complete : t.mission.failed }}
        </h2>
      </header>
      <div class="hero" :class="won ? 'won' : 'lost'">
        <p class="label">{{ t.mission.time }}</p>
        <p class="time">{{ raceTime(snapshot.time) }}</p>
        <p v-if="reasonText" class="reason">{{ reasonText }}</p>
      </div>
      <div class="buttons">
        <button ref="again" class="primary" @click="emit('again')">{{ t.mission.again }}</button>
        <button @click="emit('menu')">{{ t.mission.menu }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed; inset: 0; z-index: 8; display: flex; align-items: center; justify-content: center;
  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)); background: #000b; font: 15px/1.4 system-ui, sans-serif; color: #eef3f7;
}
.card {
  display: flex; flex-direction: column; gap: 12px; width: min(380px, 100%); max-height: 100%; overflow: auto;
  box-sizing: border-box; padding: 20px; border-radius: 16px; background: #101923; border: 1px solid #2c3d4e;
  box-shadow: 0 14px 40px #000a; font-variant-numeric: tabular-nums;
}
.head { text-align: center; }
p { margin: 0; }
.name { font-size: 13px; color: #8fa6ba; font-weight: 600; }
h2 { margin: 2px 0 0; font-size: 24px; }
h2.won { color: #7ef09a; }
h2.lost { color: #ff8080; }
.hero {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 14px 12px; border-radius: 12px; background: #162230; border: 1px solid #253647; text-align: center;
}
.hero.won { border-color: #3c8f5e; background: linear-gradient(180deg, #162a24, #14212c); }
.hero.lost { border-color: #7d3636; background: linear-gradient(180deg, #2a1618, #191820); }
.label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8fa6ba; }
.time { font-size: 38px; font-weight: 800; line-height: 1.1; }
.reason { margin-top: 4px; font-size: 14px; color: #ffb8b0; }
.buttons { display: flex; gap: 8px; }
button {
  flex: 1; min-height: 44px; font: inherit; font-weight: 600; color: inherit; cursor: pointer;
  border: 1px solid #2c3d4e; background: #17222e; border-radius: 10px;
}
button.primary { background: #ff8a3d; color: #1a0d02; border-color: #ff8a3d; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
</style>
