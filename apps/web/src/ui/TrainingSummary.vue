<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AchievementSpec } from '@f-light/core/achievements';
import type { TutorialProgress } from '@f-light/core/progress';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';
import { achievementLabel } from './achievementLabel';
import { vWindow } from './windows';

const props = defineProps<{
  snapshot: TrainingSnapshot;
  unlocked: readonly AchievementSpec[];
  best?: TutorialProgress;
}>();

const emit = defineEmits<{
  replay: [];
  next: [tutorialId: string];
  menu: [];
}>();

const nextBtn = ref<HTMLButtonElement>();
const replayBtn = ref<HTMLButtonElement>();
onMounted(() => (hasNext.value ? nextBtn.value : replayBtn.value)?.focus({ preventScroll: true })); // it would open scrolled down to the button

const lessonName = computed(() =>
  t.tutorials[props.snapshot.tutorialId as keyof typeof t.tutorials]?.name ?? props.snapshot.tutorialId);

const nextLessonName = computed(() => {
  const id = props.snapshot.nextTutorialId;
  return id ? t.tutorials[id as keyof typeof t.tutorials]?.name ?? id : '';
});

const grade = computed(() => props.snapshot.grade);
const hasNext = computed(() => grade.value.passed && !!props.snapshot.nextTutorialId);

const formatTime = (sec: number) => {
  const whole = Math.max(0, Math.round(sec));
  const mins = Math.floor(whole / 60);
  const rem = String(whole % 60).padStart(2, '0');
  return `${mins}:${rem}`;
};

const scoreLabel = (key: string) =>
  t.training.scoreLabels[key as keyof typeof t.training.scoreLabels] ?? key;
</script>

<template>
  <div class="backdrop" role="dialog" v-window aria-labelledby="lesson-done">
    <div class="card" :class="{ wide: grade.breakdown.length }">
      <header class="head">
        <p class="name">{{ lessonName }}</p>
        <h2 id="lesson-done">{{ grade.passed ? t.training.lessonComplete : t.training.lessonNotPassed }}</h2>
      </header>
      <div class="hero" :class="grade.passed ? 'good' : 'short'">
        <p class="big">{{ grade.score }}%</p>
        <div
          class="gbar"
          role="img"
          :aria-label="`${grade.score}% — ${t.training.passMark(grade.passScore)}`"
        >
          <span :class="{ passed: grade.passed }" :style="{ width: `${Math.min(100, grade.score)}%` }" />
          <i :style="{ left: `${grade.passScore}%` }" />
        </div>
        <p class="note">{{ grade.passed ? t.training.passMark(grade.passScore) : t.training.passNeeded(grade.passScore) }}</p>
        <p class="note">
          <span>{{ t.training.elapsed(formatTime(snapshot.elapsed)) }}</span>
          <span>{{ t.training.attempts(snapshot.attempts) }}</span>
        </p>
        <p v-if="best?.bestScore !== undefined || best?.bestTime !== undefined" class="note best">
          <span v-if="best?.bestScore !== undefined">{{ t.training.bestScore(best.bestScore) }}</span>
          <span v-if="best?.bestTime !== undefined">{{ t.training.bestTime(formatTime(best.bestTime)) }}</span>
        </p>
      </div>

      <div v-if="grade.breakdown.length || (grade.passed && unlocked.length)" class="side lists">
        <ul v-if="grade.breakdown.length" class="rows">
          <li v-for="item in grade.breakdown" :key="item.labelKey">
            <span>{{ scoreLabel(item.labelKey) }}</span>
            <b :class="{ full: item.earned >= item.possible }">{{ t.training.pointsOf(item.earned, item.possible) }}</b>
          </li>
        </ul>
        <ul v-if="grade.passed && unlocked.length" class="rows">
          <li v-for="a in unlocked" :key="a.id">
            <span class="tag">{{ t.training.achievementUnlocked }}</span>
            <b>{{ achievementLabel(a) }}</b>
          </li>
        </ul>
      </div>

      <button v-if="hasNext" ref="nextBtn" type="button" class="primary next" @click="emit('next', snapshot.nextTutorialId!)">
        {{ t.training.nextLesson }}<span v-if="nextLessonName" class="next-name"> · {{ nextLessonName }}</span>
      </button>
      <div class="buttons">
        <button ref="replayBtn" type="button" :class="{ primary: !hasNext }" @click="emit('replay')">{{ t.training.replay }}</button>
        <button type="button" @click="emit('menu')">{{ t.training.backToMenu }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./resultCard.css"></style>
<style scoped>
/* The lesson's last second has darkened the view (TrainingHud's .scene-fade): the card comes in over it. */
.backdrop { background: none; animation: come 0.35s ease-out; }
@keyframes come { from { opacity: 0; transform: translateY(10px); } }
@media (prefers-reduced-motion: reduce) { .backdrop { animation: none; } }
.gbar { position: relative; width: 100%; height: 8px; margin: 6px 0 4px; border-radius: 99px; background: #243444; }
.gbar span { display: block; height: 100%; border-radius: 99px; background: #ff8a3d; }
.gbar span.passed { background: #7ef09a; }
.gbar i { position: absolute; top: -4px; bottom: -4px; width: 2px; background: #eef3f7; }
.note { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 14px; font-size: 13px; color: #a9bac9; }
.best { color: #6fd0ff; }
.lists { display: flex; flex-direction: column; gap: 8px; }
.full { color: #8be3a1; }
.next { flex: none; padding: 6px 12px; }
.next-name { font-weight: 400; }
@media (max-height: 520px) and (min-width: 560px) {
  /* One row more than the others': the next lesson, above the buttons. */
  .card.wide { grid-template-rows: auto auto minmax(0, 1fr) auto auto; }
  .wide .lists { overflow: auto; }
  .wide .next { grid-column: 1 / 3; }
}
</style>
