<script setup lang="ts">
import { computed, ref } from 'vue';
import type { StickMode } from '@f-light/core/input';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';
import { useCardSpace } from './cardSpace';
import { trainingCopy, type TrainingInputKind } from './trainingCopy';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  snapshot: TrainingSnapshot;
  inputKind: TrainingInputKind;
  stickMode: StickMode;
  /** The note at the Menu button (InGameMenu.vue) is where the card would be: it makes room. */
  underNote?: boolean;
  /** A question is up over the flight (VrChoice.vue), its title where the banner would be: the banner waits. */
  asking?: boolean;
}>();
const emit = defineEmits<{ retryStep: []; restartLesson: []; skipStep: [] }>();

const card = ref<HTMLElement | null>(null);
useCardSpace(card);
const copy = computed(() => trainingCopy(props.snapshot, props.inputKind, props.stickMode));
/** "Your controller" (docs/TRAINING.md): a small card (the action's name), the big banner instead of lines. */
const minimal = computed(() => props.snapshot.hud === 'minimal');
/** The big message: the step's banner, or what went wrong. */
const banner = computed(() => (props.asking ? '' : props.snapshot.phase === 'failed' ? copy.value.fail : copy.value.banner));
</script>

<template>
  <aside
    v-if="snapshot.phase !== 'lesson_complete'"
    ref="card"
    class="training-hud"
    data-covers
    :class="[snapshot.phase, { minimal, 'under-note': underNote }]"
    :data-step="snapshot.stepId"
    role="status"
    aria-live="polite"
  >
    <div class="top">
      <span v-if="minimal" class="lesson">{{ copy.prompt }}</span>
      <template v-else>
        <span class="lesson">{{ copy.lesson }}</span>
        <span class="step">{{ copy.step }}</span>
        <span class="timer">{{ copy.timer }}</span>
      </template>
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

    <template v-if="!minimal">
    <p v-if="snapshot.phase === 'step_complete'" class="prompt done">{{ t.training.stepComplete }}</p>
    <p v-else-if="snapshot.phase === 'failed'" class="prompt fail" role="alert">
      {{ copy.fail }}
      <span v-if="snapshot.failResetIn > 0" class="countdown">{{ t.training.restartingIn(snapshot.failResetIn) }}</span>
    </p>
    <p v-else class="prompt">{{ copy.prompt }}</p>

    <div v-if="copy.cue" class="cue-pill" :class="{ ok: copy.cueOk }">{{ copy.cue }}</div>

    <p v-if="snapshot.phase === 'running' && copy.hint" class="hint-line">
      {{ copy.hint }}
    </p>

    <p v-if="copy.warning && snapshot.phase === 'running'" class="warn" role="alert">
      {{ copy.warning }}
    </p>

    <div v-if="snapshot.phase === 'running'" class="progress-row">
      <div class="bar"><span :style="{ width: `${Math.round(snapshot.stepProgress * 100)}%` }" /></div>
      <span v-if="copy.detail" class="detail">{{ copy.detail }}</span>
    </div>
    </template>
  </aside>

  <div v-if="snapshot.fade > 0" class="scene-fade" :style="{ opacity: snapshot.fade }" aria-hidden="true" />
  <Transition name="banner">
    <p v-if="banner" :key="banner" class="banner" role="status" aria-live="assertive">{{ banner }}</p>
  </Transition>

  <div
    v-if="!minimal && snapshot.phase === 'running' && snapshot.liveCue && copy.live"
    class="center-cue"
    :class="snapshot.liveCue.tone"
    aria-live="polite"
  >
    <span class="cue-text">{{ copy.live }}</span>
    <span v-if="snapshot.liveCue.dir" class="cue-dir" aria-hidden="true">{{ snapshot.liveCue.dir }}</span>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped>
/* "Your controller": the big message, the scene change's fade. */
.banner {
  position: fixed; left: 50%; top: max(22vh, calc(var(--card-bottom, 0px) + 8px)); /* below the card on a phone */ transform: translateX(-50%); z-index: 6;
  box-sizing: border-box; margin: 0; padding: 8px 16px; width: max-content; max-width: min(90vw, 26em); text-align: center; text-wrap: balance; pointer-events: none;
  /* App.vue's .hint, larger. */
  border-radius: 8px; background: #000a; color: #fff; font: 600 clamp(18px, 3.4vh, 30px)/1.3 system-ui, sans-serif;
}
.banner-enter-active, .banner-leave-active { transition: opacity 250ms ease; }
.banner-enter-from, .banner-leave-to { opacity: 0; }
.scene-fade { position: fixed; inset: 0; z-index: 5; background: #000; pointer-events: none; }
.minimal .top { margin-bottom: 0; }
.training-hud.minimal {
  /* Top left, out of the way of the airplane and the banner (docs/TRAINING.md, "Card"). */
  left: max(12px, env(safe-area-inset-left)); transform: none; width: auto; max-width: min(420px, calc(100vw - 24px));
}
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
  font: 14px/1.35 system-ui, sans-serif;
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
  min-height: 30px;
  padding: 2px 8px;
  border: 1px solid #304558;
  border-radius: 6px;
  background: #17222e;
  color: #d6e1eb;
  font: 600 12px/1.4 system-ui, sans-serif;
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
  top: max(26%, calc(var(--card-bottom, 0px) + 8px));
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
  font: 600 16px/1.25 system-ui, sans-serif;
}
.center-cue.ok {
  border-color: #5ee07eaa;
  color: #9bf2b0;
}
.center-cue.warn {
  border-color: #ff5c5ccc;
  background: #2b0f12d4;
  color: #ffb0b0;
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
  .center-cue { top: max(24%, calc(var(--card-bottom, 0px) + 8px)); padding: 5px 12px; font-size: 14px; }
}
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .training-hud { top: max(56px, calc(env(safe-area-inset-top) + 48px)); }
}
/* On its side: between the flight data and the performance readout. */
@media (orientation: landscape) and (max-height: 500px) {
  .training-hud:not(.minimal) { width: min(500px, calc(100vw - 330px)); }
  .wid { display: none; }
  .nar { display: inline; }
  /* What to do and how far it is in one row, for a lower card. */
  .training-hud:not(.minimal) { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
  .training-hud:not(.minimal) > * { flex: 1 0 100%; margin: 0; }
  .training-hud > .cue-pill { flex: none; padding: 0 10px; }
  .training-hud > .progress-row { flex: 1 0 90px; }
}
@media (orientation: landscape) and (max-height: 340px) {
  .training-hud { top: max(48px, calc(env(safe-area-inset-top) + 42px)); }
}
@media (max-width: 500px) {
  .wid { display: none; }
  .nar { display: inline; }
}
/* Signs alone: as far apart as fingers need. */
@media (max-width: 500px), (orientation: landscape) and (max-height: 500px) { .actions button { min-width: 38px; } }
/* Below the note; on a phone on its side, where the banner is there, beside it. */
.training-hud { transition: translate 300ms ease; }
.training-hud.under-note { translate: 0 46px; }
@media (orientation: landscape) and (max-height: 500px) { .training-hud.under-note { translate: 300px 0; } }
@media (prefers-reduced-motion: reduce) { .training-hud { transition: none; } }
</style>
