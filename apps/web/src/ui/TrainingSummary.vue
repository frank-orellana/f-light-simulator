<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AchievementSpec } from '@f-light/core/achievements';
import type { TutorialProgress } from '@f-light/core/progress';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';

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
onMounted(() => (hasNext.value ? nextBtn.value : replayBtn.value)?.focus());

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

const achievementLabel = (a: AchievementSpec) => {
  if (a.kind === 'track' && a.trackId) {
    return t.training.trackUnlocked(t.tutorialTracks[a.trackId]);
  }
  if (a.tutorialId) {
    return t.tutorials[a.tutorialId as keyof typeof t.tutorials]?.name ?? a.id;
  }
  return a.id;
};
</script>

<template>
  <div
    class="summary-backdrop"
    role="dialog"
    aria-modal="true"
    :aria-label="grade.passed ? t.training.lessonComplete : t.training.lessonNotPassed"
  >
    <div class="summary-card">
      <div class="badge" :class="{ passed: grade.passed }" aria-hidden="true">
        {{ grade.passed ? '✓' : '!' }}
      </div>
      <h2>{{ grade.passed ? t.training.lessonComplete : t.training.lessonNotPassed }}</h2>
      <p class="lesson">{{ lessonName }}</p>

      <div class="grade-head">
        <span class="pct" :class="{ passed: grade.passed }">{{ grade.score }}%</span>
        <span class="grade-note">
          {{ grade.passed ? t.training.passMark(grade.passScore) : t.training.passNeeded(grade.passScore) }}
        </span>
      </div>

      <div
        class="gbar"
        role="img"
        :aria-label="`${grade.score}% — ${t.training.passMark(grade.passScore)}`"
      >
        <span :class="{ passed: grade.passed }" :style="{ width: `${Math.min(100, grade.score)}%` }" />
        <i :style="{ left: `${grade.passScore}%` }" />
      </div>

      <ul v-if="grade.breakdown.length" class="breakdown">
        <li v-for="item in grade.breakdown" :key="item.labelKey">
          <span class="label">{{ scoreLabel(item.labelKey) }}</span>
          <span class="pts" :class="{ full: item.earned >= item.possible }">
            {{ t.training.pointsOf(item.earned, item.possible) }}
          </span>
        </li>
      </ul>

      <div class="stats">
        <span>{{ t.training.elapsed(formatTime(snapshot.elapsed)) }}</span>
        <span>{{ t.training.attempts(snapshot.attempts) }}</span>
      </div>

      <div v-if="best?.bestScore !== undefined || best?.bestTime !== undefined" class="bests">
        <span v-if="best?.bestScore !== undefined">{{ t.training.bestScore(best.bestScore) }}</span>
        <span v-if="best?.bestTime !== undefined">{{ t.training.bestTime(formatTime(best.bestTime)) }}</span>
      </div>

      <ul v-if="grade.passed && unlocked.length" class="achievements">
        <li v-for="a in unlocked" :key="a.id">
          <span class="tag">{{ t.training.achievementUnlocked }}</span>
          <b>{{ achievementLabel(a) }}</b>
        </li>
      </ul>

      <div class="buttons">
        <button
          v-if="hasNext"
          ref="nextBtn"
          type="button"
          class="primary"
          @click="emit('next', snapshot.nextTutorialId!)"
        >
          {{ t.training.nextLesson }}<span v-if="nextLessonName" class="next-name"> · {{ nextLessonName }}</span>
        </button>
        <button
          ref="replayBtn"
          type="button"
          :class="{ primary: !hasNext }"
          @click="emit('replay')"
        >
          {{ t.training.replay }}
        </button>
        <button type="button" @click="emit('menu')">{{ t.training.backToMenu }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.summary-backdrop {
  position: fixed;
  inset: 0;
  z-index: 8;
  display: flex;
  padding: 12px;
  box-sizing: border-box;
  overflow: auto;
  background: rgba(5, 9, 13, 0.72);
  backdrop-filter: blur(4px);
}
.summary-card {
  margin: auto;
  width: 100%;
  max-width: 440px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 20px;
  border-radius: 16px;
  border: 1px solid #2c3d4e;
  background: #111b25;
  color: #eef3f7;
  font: 15px/1.4 Barlow, system-ui, sans-serif;
  text-align: center;
}
.badge {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 30px;
  font-weight: 700;
  background: #ff8a3d;
  color: #1a0d02;
}
.badge.passed {
  background: #3ecf8e;
  color: #06130d;
}
h2 {
  margin: 0;
  font: 700 32px/1.1 'Barlow Condensed', Barlow, sans-serif;
}
.lesson {
  margin: 0;
  font-weight: 600;
  color: #eef3f7;
}
.grade-head {
  display: flex;
  align-items: baseline;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
}
.pct {
  font: 700 52px/1 'Barlow Condensed', Barlow, sans-serif;
  font-variant-numeric: tabular-nums;
  color: #ff8a3d;
}
.pct.passed { color: #3ecf8e; }
.grade-note {
  font-size: 14px;
  color: #a9bac9;
}
.gbar {
  position: relative;
  width: 100%;
  height: 8px;
  border-radius: 99px;
  background: #243444;
}
.gbar span {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: #ff8a3d;
}
.gbar span.passed { background: #3ecf8e; }
.gbar i {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 2px;
  background: #eef3f7;
}
.breakdown {
  list-style: none;
  margin: 0;
  padding: 0;
  width: 100%;
  display: grid;
  gap: 4px;
  font-size: 14px;
}
.breakdown li {
  display: flex;
  justify-content: space-between;
  color: #c3d0db;
}
.breakdown .pts { font-weight: 600; font-variant-numeric: tabular-nums; color: #eef3f7; }
.breakdown .pts.full { color: #8be3a1; }
.stats {
  display: flex;
  justify-content: center;
  gap: 16px;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: #a9bac9;
}
.bests {
  display: flex;
  justify-content: center;
  gap: 14px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #6fd0ff;
}
.achievements {
  list-style: none;
  margin: 0;
  padding: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.achievements li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #17222e;
  text-align: left;
}
.achievements .tag {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #ffb178;
}
.buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
button {
  min-height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  border: 1px solid #2c3d4e;
  background: #17222e;
  color: #eef3f7;
  font: 600 15px Barlow, system-ui, sans-serif;
  cursor: pointer;
}
button:focus-visible {
  outline: 3px solid #6fd0ff;
  outline-offset: 2px;
}
button.primary {
  border-color: #ff8a3d;
  background: #ff8a3d;
  color: #1a0d02;
  font-weight: 700;
}
.next-name { font-weight: 400; }

@media (max-width: 380px), (max-height: 340px) {
  .summary-card { padding: 12px; gap: 6px; }
  .badge { width: 40px; height: 40px; font-size: 22px; }
  .breakdown, .next-name { display: none; }
}
@media (orientation: landscape) and (max-height: 340px) {
  .summary-card h2 { font-size: 22px; }
  .buttons { flex-direction: row; }
  button { flex: 1; min-height: 32px; }
}
</style>
