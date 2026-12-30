<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AssistLevel } from '@f-light/core/assist';
import type { Mission } from '@f-light/core/mission/mission';
import type { MissionSnapshot } from '@f-light/core/mission/runner';
import { t } from '../i18n';
import { useCardSpace } from './cardSpace';
import FigureGuide from './FigureGuide.vue';
import { raceTime } from './raceTime';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  missionId: string;
  mission: Mission;
  snapshot: MissionSnapshot;
  /** The flight mode flown, on an aircraft with one. */
  assist?: AssistLevel;
  /** A notch of flaps called for in an engine-out glide, shown in place of the failure. */
  flaps?: string;
}>();
defineEmits<{ level: [level: AssistLevel] }>();

const card = ref<HTMLElement | null>(null);
useCardSpace(card);
const copy = computed(() => t.missions[props.missionId as keyof typeof t.missions]);
const title = computed(() => copy.value?.name ?? props.missionId);
const objectiveText = computed(() => {
  const id = props.snapshot.next?.id;
  if (!id || !copy.value) return '';
  return (copy.value.objectives as Record<string, string>)[id] ?? id;
});
const stepNumber = computed(() => Math.min(props.snapshot.index + 1, props.snapshot.count));
const clock = computed(() => raceTime(props.snapshot.timeLeft ?? props.snapshot.time));
/** An air show's figures (loops, rolls, steep turns) in order: the one to fly now, which of how many, and each one's state. */
const figures = computed(() => {
  const { next, index } = props.snapshot, trigger = next?.trigger;
  if (trigger?.kind !== 'manoeuvre') return null;
  const all = props.mission.objectives.flatMap((o, i) => (o.trigger.kind === 'manoeuvre' ? [i] : []));
  const now = all.indexOf(index);
  return {
    text: t.mission.figure(now + 1, all.length, t.mission.figures[trigger.manoeuvre]),
    steps: all.map((i) => (i < index ? 'done' : i === index ? 'now' : 'todo')),
  };
});
/** In an air show, a small moving picture of what to fly now. */
const guide = computed(() => {
  const trigger = props.snapshot.next?.trigger;
  if (!trigger || !props.mission.objectives.some((o) => o.trigger.kind === 'manoeuvre')) return null;
  return trigger.kind === 'manoeuvre' ? trigger.manoeuvre : trigger.kind === 'gate' ? 'pass' : trigger.kind === 'landing' ? 'land' : null;
});
/** Easy and Trainer never let it turn over, and Easy banks too little for a steep turn: a mode that can fly the figure. */
const tooTame = computed((): { message: string; level: AssistLevel } | null => {
  const trigger = props.snapshot.next?.trigger, assist = props.assist;
  if (trigger?.kind !== 'manoeuvre' || (assist !== 'easy' && assist !== 'trainer')) return null;
  const name = t.assists[assist].name;
  if (trigger.manoeuvre === 'loop' || trigger.manoeuvre === 'roll') return { message: t.mission.modeHolds(name), level: 'sport' };
  return assist === 'easy' ? { message: t.mission.modeShallow(name), level: 'trainer' } : null;
});
/** A hover held or a target kept near: how much of it so far, 0 to 1. */
const heldShare = computed(() => (props.snapshot.held ? Math.min(1, props.snapshot.held.seconds / props.snapshot.held.needed) : 0));
</script>

<template>
  <div v-if="snapshot.phase === 'flying'" ref="card" class="mission-top" data-covers>
    <aside class="mission-hud" role="status" aria-live="polite">
      <div class="top">
        <span class="title">{{ title }}</span>
        <span class="step">{{ t.mission.objective(stepNumber, snapshot.count) }}</span>
        <span class="timer">{{ clock }}</span>
      </div>
      <div class="task">
        <FigureGuide v-if="guide" :key="guide" :figure="guide" />
        <div>
          <p v-if="objectiveText" class="obj">{{ objectiveText }}</p>
          <div v-if="figures" class="figures">
            <span>{{ figures.text }}</span>
            <span v-for="(step, i) in figures.steps" :key="i" class="dot" :class="step" />
          </div>
        </div>
      </div>
      <div v-if="tooTame" class="mode">
        <span>{{ tooTame.message }}</span>
        <button @click="$emit('level', tooTame.level)">{{ t.mission.switchMode(t.assists[tooTame.level].name) }}</button>
      </div>
      <div v-if="snapshot.held" class="held">
        <span class="bar"><span :style="{ width: `${heldShare * 100}%` }" /></span>
        <span class="secs">{{ t.mission.held(snapshot.held.seconds, snapshot.held.needed) }}</span>
      </div>
      <p v-if="snapshot.loaded" class="loaded">{{ t.mission.loaded }}</p>
    </aside>
    <div v-if="flaps" class="engine-out flaps" role="alert">
      <strong>{{ flaps }}</strong>
      <span>{{ t.mission.flapsSub }}</span>
    </div>
    <div v-else-if="snapshot.engineOut" class="engine-out" role="alert">
      <strong>{{ t.mission.engineOutBanner }}</strong>
      <span>{{ t.mission.engineOutSub }}</span>
    </div>
  </div>
</template>

<style scoped>
/* The card, and a warning under it. */
.mission-top {
  position: fixed;
  top: max(66px, calc(env(safe-area-inset-top) + 54px));
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  width: min(460px, calc(100vw - 24px));
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  pointer-events: none;
}
.mission-hud {
  align-self: stretch;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid #2e4256;
  background: #0d141cd8;
  color: #eef3f7;
  font: 14px/1.35 system-ui, sans-serif;
}
.top { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #a9bac9; }
.title { font-weight: 700; color: #eef3f7; }
.step {
  padding: 1px 7px; border-radius: 99px; background: #ff8a3d33; color: #ffb178; font-weight: 600;
}
.timer { margin-left: auto; font-variant-numeric: tabular-nums; font-weight: 600; color: #c7d6e3; }
.obj { margin: 5px 0 0; font-size: 14px; font-weight: 600; color: #eef3f7; }
.figures { display: flex; align-items: center; gap: 6px; margin-top: 5px; font-size: 13px; font-weight: 700; color: #ffb178; }
.figures span:first-child { margin-right: 4px; }
.dot { width: 9px; height: 9px; border-radius: 50%; border: 2px solid #ffb178; box-sizing: border-box; }
.dot.done { background: #3fd17a; border-color: #3fd17a; }
.dot.now { background: #ff8a3d; border-color: #ff8a3d; }
.task { display: flex; align-items: center; gap: 10px; }
.mode { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; font-size: 13px; font-weight: 600; color: #ffd27a; }
.mode button {
  flex: none; min-height: 40px; padding: 0 14px; border: 0; border-radius: 9px; background: #ff8a3d; color: #1b1108;
  font: inherit; font-weight: 700; pointer-events: auto; cursor: pointer;
}
.held { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.bar { flex: 1; height: 6px; border-radius: 3px; background: #2e4256; overflow: hidden; }
.bar span { display: block; height: 100%; background: #3fd17a; }
.secs { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; color: #c7d6e3; }
.loaded { margin: 5px 0 0; font-size: 12px; font-weight: 700; color: #ffd27a; }

.engine-out {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 18px;
  border-radius: 10px;
  border: 1px solid #ff5c5ccc;
  background: #2b0f12e0;
  color: #ffd0d0;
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
.engine-out.flaps { border-color: #ffc14dcc; background: #2a1e08e0; color: #ffe7bd; }
.engine-out.flaps strong { color: #ffc14d; }
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .mission-top { top: max(56px, calc(env(safe-area-inset-top) + 48px)); }
  .mission-hud { padding: 8px 10px; }
}
/* On its side: between the flight data and the performance readout. */
@media (orientation: landscape) and (max-height: 500px) {
  .mission-top { width: min(460px, calc(100vw - 330px)); }
}
</style>
