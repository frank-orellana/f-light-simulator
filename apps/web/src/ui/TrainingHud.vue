<script setup lang="ts">
import { computed } from 'vue';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';

const props = defineProps<{ snapshot: TrainingSnapshot }>();
const emit = defineEmits<{ retryStep: []; skipStep: [] }>();

const lessonName = computed(() =>
  t.tutorials[props.snapshot.tutorialId as keyof typeof t.tutorials]?.name ?? props.snapshot.tutorialId);

const stepCopy = computed(() =>
  t.training.steps[props.snapshot.promptKey as keyof typeof t.training.steps]);

const statusDetail = computed(() => {
  const p = props.snapshot.promptParams;
  if (typeof p.gatesDone === 'number' && typeof p.gatesTotal === 'number') {
    return t.training.gatesProgress(p.gatesDone, p.gatesTotal);
  }
  if (typeof p.holdLeft === 'string' && props.snapshot.stepProgress > 0) {
    return t.training.holdRemaining(p.holdLeft);
  }
  return '';
});

const warningText = computed(() => {
  const k = props.snapshot.warningKey;
  return k ? t.training.warnings[k as keyof typeof t.training.warnings] : '';
});

const failText = computed(() => {
  const k = props.snapshot.failKey;
  return k ? t.training.fails[k as keyof typeof t.training.fails] : '';
});
</script>

<template>
  <aside
    v-if="snapshot.phase !== 'lesson_complete'"
    class="training-hud"
    :class="snapshot.phase"
    role="status"
    aria-live="polite"
  >
    <div class="top">
      <span class="lesson">{{ lessonName }}</span>
      <span class="step">{{ t.training.stepOf(snapshot.stepIndex + 1, snapshot.stepCount) }}</span>
      <div class="actions">
        <button type="button" @click="emit('retryStep')">{{ t.training.retryStep }}</button>
        <button type="button" @click="emit('skipStep')">{{ t.training.skipStep }}</button>
      </div>
    </div>

    <p v-if="snapshot.phase === 'step_complete'" class="prompt done">{{ t.training.stepComplete }}</p>
    <p v-else-if="snapshot.phase === 'failed'" class="prompt fail">{{ failText }}</p>
    <p v-else class="prompt">{{ stepCopy?.prompt ?? snapshot.promptKey }}</p>

    <p v-if="snapshot.phase === 'running' && snapshot.hintKey && stepCopy?.hint" class="hint-line">
      {{ stepCopy.hint }}
    </p>

    <p v-if="warningText && snapshot.phase === 'running'" class="warn" role="alert">
      {{ warningText }}
    </p>

    <div v-if="snapshot.phase === 'running'" class="progress-row">
      <div class="bar"><span :style="{ width: `${Math.round(snapshot.stepProgress * 100)}%` }" /></div>
      <span v-if="statusDetail" class="detail">{{ statusDetail }}</span>
    </div>
  </aside>
</template>

<style scoped>
.training-hud {
  position: fixed;
  top: max(10px, env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  width: min(500px, calc(100vw - 24px));
  box-sizing: border-box;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid #2e4256;
  background: #0d141cd8;
  color: #eef3f7;
  font: 14px/1.35 Barlow, system-ui, sans-serif;
  backdrop-filter: blur(6px);
}
.training-hud.step_complete { border-color: #5ee07e; }
.training-hud.failed { border-color: #ff5c5c; }
.top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 12px;
  color: #a9bac9;
}
.lesson { font-weight: 600; color: #eef3f7; }
.step {
  padding: 1px 7px;
  border-radius: 99px;
  background: #ff8a3d33;
  color: #ffb178;
  font-weight: 600;
}
.actions { margin-left: auto; display: flex; gap: 6px; }
.actions button {
  padding: 2px 8px;
  border: 1px solid #304558;
  border-radius: 6px;
  background: #17222e;
  color: #d6e1eb;
  font: 600 12px/1.4 Barlow, system-ui, sans-serif;
  cursor: pointer;
}
.actions button:hover { border-color: #5d7b96; color: #fff; }
.prompt {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.prompt.done { color: #7ef09a; }
.prompt.fail { color: #ff8080; }
.hint-line {
  margin: 4px 0 0;
  font-size: 13px;
  color: #8fd4ff;
}
.warn {
  margin: 6px 0 0;
  padding: 3px 8px;
  border-radius: 6px;
  background: #ff4d4d26;
  color: #ff9c9c;
  font-size: 12px;
  font-weight: 600;
}
.progress-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}
.bar {
  flex: 1;
  height: 6px;
  border-radius: 99px;
  background: #1e2d3d;
  overflow: hidden;
}
.bar span {
  display: block;
  height: 100%;
  background: #ff8a3d;
  transition: width 120ms linear;
}
.detail {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #c7d6e3;
  white-space: nowrap;
}
@media (max-width: 640px) {
  .training-hud { top: auto; bottom: max(10px, env(safe-area-inset-bottom)); padding: 8px 10px; }
  .prompt { font-size: 14px; }
}
</style>
