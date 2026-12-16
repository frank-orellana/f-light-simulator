<script setup lang="ts">
import { computed } from 'vue';
import { sticksFor, type ControlName, type StickMode } from '@f-light/core/input';
import { CHECKLISTS, type ChecklistKind } from '@f-light/core/checklists';
import type { KeyAction } from '@f-light/core/keys';
import type { ControllerType } from '@f-light/core/profile';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';
import { keyHints, keyLabel } from './keyHints';

export type TrainingInputKind = ControllerType | 'keyboard' | 'touch';

const props = defineProps<{
  snapshot: TrainingSnapshot;
  inputKind: TrainingInputKind;
  stickMode: StickMode;
}>();
const emit = defineEmits<{ retryStep: []; restartLesson: []; skipStep: [] }>();

const lessonName = computed(() =>
  t.tutorials[props.snapshot.tutorialId as keyof typeof t.tutorials]?.name ?? props.snapshot.tutorialId);

/** A checklist item's step (core lessons/checklist.ts): the checklist's own words, and its key. */
const checklistCopy = computed(() => {
  const [head, kind, phase, item] = props.snapshot.promptKey.split('.');
  const words = head === 'checklist' ? t.checklist.items[kind]?.[item] : undefined;
  if (!words) return undefined;
  const key = CHECKLISTS[kind as ChecklistKind]
    ?.find((p) => p.id === phase)?.items.find((i) => i.id === item) as { key?: KeyAction } | undefined;
  const code = key?.key && keyHints.value?.[key.key];
  return {
    prompt: t.training.checklistItem(t.checklist.phases[kind]?.[phase] ?? phase, words),
    hint: code ? t.training.checklistKey(keyLabel(code)) : t.training.checklistRead,
  };
});
const stepCopy = computed(() =>
  t.training.steps[props.snapshot.promptKey as keyof typeof t.training.steps] ?? checklistCopy.value);

const KEYS: Record<ControlName, [KeyAction, KeyAction]> = {
  yaw: ['yawLeft', 'yawRight'],
  roll: ['rollLeft', 'rollRight'],
  throttle: ['throttleDown', 'throttleUp'],
  pitch: ['noseUp', 'noseDown'],
};

const speedReached = computed(() =>
  props.snapshot.phase === 'running'
  && props.snapshot.speedState === 'ok'
  && props.snapshot.controlHint?.control === 'throttle'
  && props.snapshot.controlHint.direction > 0);

/** Compact, controller-aware visual action cue (respects stick mode, keys, or controller type). */
const inputCue = computed(() => {
  if (speedReached.value) return t.training.speedGood;
  const h = props.snapshot.controlHint;
  if (!h || props.snapshot.phase !== 'running') return '';
  const c = h.control === 'collective' ? 'throttle' : h.control;
  if (c !== 'roll' && c !== 'pitch' && c !== 'yaw' && c !== 'throttle') return '';

  // Physical direction arrow (for pitch, positive nose-up is pulling the stick/yoke down/back).
  const isHorizontal = c === 'roll' || c === 'yaw';
  const sign = c === 'pitch' ? -h.direction : h.direction;
  const dir = isHorizontal
    ? (sign === 0 ? '◄ ►' : sign > 0 ? '►' : '◄')
    : (sign === 0 ? '▲ ▼' : sign > 0 ? '▲' : '▼');

  if (props.inputKind === 'keyboard' && keyHints.value) {
    const [negAction, posAction] = KEYS[c];
    const negKey = keyLabel(keyHints.value[negAction]);
    const posKey = keyLabel(keyHints.value[posAction]);
    // For pitch, KEYS.pitch is [noseUp (pitch +1), noseDown (pitch -1)].
    const keys = c === 'pitch'
      ? (h.direction === 0 ? `${negKey} / ${posKey}` : h.direction > 0 ? negKey : posKey)
      : (h.direction === 0 ? `${negKey} / ${posKey}` : h.direction > 0 ? posKey : negKey);
    return `${t.training.cues.pressKeys(keys)} ${dir}`;
  }

  if (props.inputKind === 'flightstick') {
    return t.training.cues.flightstick[c](dir);
  }
  if (props.inputKind === 'yoke') {
    return t.training.cues.yoke[c](dir);
  }
  if (props.inputKind === 'wheel') {
    return t.training.cues.wheel[c](dir);
  }

  // Radio, gamepad, or touch: resolve left vs right stick from the pilot's stick mode.
  const [left] = sticksFor(props.stickMode);
  const onLeft = left.x === c || left.y === c;
  const stickName = onLeft ? t.training.cues.stickLeft : t.training.cues.stickRight;
  return props.inputKind === 'touch'
    ? t.training.cues.dragStick(stickName, dir)
    : t.training.cues.moveStick(stickName, dir);
});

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

const liveCueText = computed(() => {
  const c = props.snapshot.liveCue;
  if (!c || props.snapshot.phase !== 'running') return '';
  return t.training.liveCues[c.key as keyof typeof t.training.liveCues] ?? '';
});

const timerText = computed(() => {
  const s = Math.max(0, props.snapshot.elapsed);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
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
      <span class="timer">{{ timerText }}</span>
      <div class="actions">
        <button type="button" :aria-label="t.training.retryStep" :title="t.training.retryStep" @click="emit('retryStep')">
          <span class="wid">{{ t.training.retryStep }}</span><span class="nar" aria-hidden="true">↺</span>
        </button>
        <button
          type="button" :aria-label="t.training.restartLesson" :title="t.training.restartLesson"
          @click="emit('restartLesson')"
        >
          <span class="wid">{{ t.training.restartLesson }}</span><span class="nar" aria-hidden="true">⟲</span>
        </button>
        <button type="button" :aria-label="t.training.skipStep" :title="t.training.skipStep" @click="emit('skipStep')">
          <span class="wid">{{ t.training.skipStep }}</span><span class="nar" aria-hidden="true">→⇥</span>
        </button>
      </div>
    </div>

    <p v-if="snapshot.phase === 'step_complete'" class="prompt done">{{ t.training.stepComplete }}</p>
    <p v-else-if="snapshot.phase === 'failed'" class="prompt fail" role="alert">
      {{ failText }}
      <span v-if="snapshot.failResetIn > 0" class="countdown">{{ t.training.restartingIn(snapshot.failResetIn) }}</span>
    </p>
    <p v-else class="prompt">{{ stepCopy?.prompt ?? snapshot.promptKey }}</p>

    <div v-if="inputCue" class="cue-pill" :class="{ ok: speedReached }">{{ inputCue }}</div>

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

  <div
    v-if="snapshot.phase === 'running' && snapshot.liveCue && liveCueText"
    class="center-cue"
    :class="snapshot.liveCue.tone"
    aria-live="polite"
  >
    <span class="cue-text">{{ liveCueText }}</span>
    <span v-if="snapshot.liveCue.dir" class="cue-dir" aria-hidden="true">{{ snapshot.liveCue.dir }}</span>
  </div>
</template>

<style scoped>
/* Below the in-game quick buttons, so nothing covers them. */
.training-hud {
  position: fixed;
  top: max(66px, calc(env(safe-area-inset-top) + 54px));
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
.timer {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: #c7d6e3;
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
.nar { display: none; }
.prompt {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.prompt.done { color: #7ef09a; }
.prompt.fail { color: #ff8080; }
.prompt .countdown {
  margin-left: 6px;
  color: #ffd6d6;
  font-variant-numeric: tabular-nums;
}
.cue-pill {
  display: inline-block;
  margin-top: 6px;
  padding: 2px 10px;
  border-radius: 99px;
  border: 1px solid #ff9a2e88;
  background: #ff9a2e22;
  color: #ffc580;
  font-size: 13px;
  font-weight: 600;
}
.cue-pill.ok {
  border-color: #5ee07e88;
  background: #5ee07e22;
  color: #8beea4;
}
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
.center-cue {
  position: fixed;
  top: 26%;
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 32px);
  padding: 7px 16px;
  border-radius: 99px;
  border: 1px solid #ff9a2eaa;
  background: #0d141cc4;
  color: #ffd59e;
  font: 700 16px/1.25 Barlow, system-ui, sans-serif;
  letter-spacing: 0.01em;
  box-shadow: 0 0 18px #ff9a2e38, 0 4px 16px #0006;
  backdrop-filter: blur(4px);
  text-shadow: 0 1px 4px #000a;
}
.center-cue.ok {
  border-color: #5ee07eaa;
  color: #9bf2b0;
  box-shadow: 0 0 18px #5ee07e33, 0 4px 16px #0006;
}
.center-cue.warn {
  border-color: #ff5c5ccc;
  background: #2b0f12d4;
  color: #ffb0b0;
  box-shadow: 0 0 22px #ff4d4d4d, 0 4px 16px #0008;
}
.center-cue .cue-dir {
  font-size: 18px;
  line-height: 1;
  animation: cue-pulse 0.9s ease-in-out infinite;
}
@keyframes cue-pulse {
  0%, 100% { transform: scale(1); opacity: 0.9; }
  50% { transform: scale(1.18); opacity: 1; }
}
@media (max-width: 640px) {
  .training-hud { padding: 8px 10px; }
  .prompt { font-size: 14px; }
  .center-cue { top: 24%; padding: 5px 12px; font-size: 14px; }
}
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .training-hud { top: max(56px, calc(env(safe-area-inset-top) + 48px)); }
}
@media (orientation: landscape) and (max-height: 340px) {
  .training-hud { top: max(48px, calc(env(safe-area-inset-top) + 42px)); }
}
@media (max-width: 500px) {
  .wid { display: none; }
  .nar { display: inline; }
}
</style>
