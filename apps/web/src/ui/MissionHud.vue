<script setup lang="ts">
import { computed } from 'vue';
import type { MissionSnapshot } from '@f-light/core/mission/runner';
import { t } from '../i18n';
import { raceTime } from './raceTime';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  missionId: string;
  snapshot: MissionSnapshot;
}>();

const copy = computed(() => t.missions[props.missionId as keyof typeof t.missions]);
const title = computed(() => copy.value?.name ?? props.missionId);
const objectiveText = computed(() => {
  const id = props.snapshot.next?.id;
  if (!id || !copy.value) return '';
  return (copy.value.objectives as Record<string, string>)[id] ?? id;
});
const stepNumber = computed(() => Math.min(props.snapshot.index + 1, props.snapshot.count));
const clock = computed(() => raceTime(props.snapshot.timeLeft ?? props.snapshot.time));
</script>

<template>
  <aside v-if="snapshot.phase === 'flying'" class="mission-hud" role="status" aria-live="polite">
    <div class="top">
      <span class="title">{{ title }}</span>
      <span class="step">{{ t.mission.objective(stepNumber, snapshot.count) }}</span>
      <span class="timer">{{ clock }}</span>
    </div>
    <p v-if="objectiveText" class="obj">{{ objectiveText }}</p>
  </aside>

  <div v-if="snapshot.phase === 'flying' && snapshot.engineOut" class="engine-out" role="alert">
    <strong>{{ t.mission.engineOutBanner }}</strong>
    <span>{{ t.mission.engineOutSub }}</span>
  </div>
</template>

<style scoped>
.mission-hud {
  position: fixed;
  top: max(66px, calc(env(safe-area-inset-top) + 54px));
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  width: min(460px, calc(100vw - 24px));
  box-sizing: border-box;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid #2e4256;
  background: #0d141cd8;
  color: #eef3f7;
  pointer-events: none;
  font: 14px/1.35 system-ui, sans-serif;
}
.top { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #a9bac9; }
.title { font-weight: 700; color: #eef3f7; }
.step {
  padding: 1px 7px; border-radius: 99px; background: #ff8a3d33; color: #ffb178; font-weight: 600;
}
.timer { margin-left: auto; font-variant-numeric: tabular-nums; font-weight: 600; color: #c7d6e3; }
.obj { margin: 5px 0 0; font-size: 14px; font-weight: 600; color: #eef3f7; }

.engine-out {
  position: fixed;
  top: 22%;
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 18px;
  border-radius: 10px;
  border: 1px solid #ff5c5ccc;
  background: #2b0f12e0;
  color: #ffd0d0;
  pointer-events: none;
  text-align: center;
  font: 600 14px/1.3 system-ui, sans-serif;
  box-shadow: 0 6px 20px #000a;
}
.engine-out strong {
  color: #ff6b6b;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.08em;
}
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .mission-hud { top: max(56px, calc(env(safe-area-inset-top) + 48px)); padding: 8px 10px; }
}
</style>
