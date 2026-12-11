<script setup lang="ts">
import { computed } from 'vue';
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

const lessonName = computed(() =>
  t.tutorials[props.snapshot.tutorialId as keyof typeof t.tutorials]?.name ?? props.snapshot.tutorialId);

const grade = computed(() => props.snapshot.grade);

const formatTime = (sec: number) => {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${rem}` : `${s.toFixed(1)} s`;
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
      <div class="score-ring" :class="{ passed: grade.passed }">
        <span class="pct">{{ grade.score }}%</span>
      </div>
      <h2>{{ grade.passed ? t.training.lessonComplete : t.training.lessonNotPassed }}</h2>
      <p class="lesson">{{ lessonName }}</p>
      <p v-if="!grade.passed" class="needed">{{ t.training.passNeeded(grade.passScore) }}</p>

      <div class="stats">
        <span>{{ t.training.elapsed(snapshot.elapsed.toFixed(1)) }}</span>
        <span>{{ t.training.attempts(snapshot.attempts) }}</span>
      </div>

      <div v-if="best?.bestScore !== undefined || best?.bestTime !== undefined" class="bests">
        <span v-if="best?.bestScore !== undefined">{{ t.training.bestScore(best.bestScore) }}</span>
        <span v-if="best?.bestTime !== undefined">{{ t.training.bestTime(formatTime(best.bestTime)) }}</span>
      </div>

      <ul v-if="grade.breakdown.length" class="breakdown">
        <li v-for="item in grade.breakdown" :key="item.labelKey">
          <span class="label">{{ scoreLabel(item.labelKey) }}</span>
          <span class="pts" :class="{ full: item.earned >= item.possible }">{{ item.earned }} / {{ item.possible }}</span>
        </li>
      </ul>

      <ul v-if="grade.passed && unlocked.length" class="achievements">
        <li v-for="a in unlocked" :key="a.id">
          <span class="tag">{{ t.training.achievementUnlocked }}</span>
          <b>{{ achievementLabel(a) }}</b>
        </li>
      </ul>

      <div class="buttons">
        <button
          v-if="grade.passed && snapshot.nextTutorialId"
          type="button"
          class="primary"
          @click="emit('next', snapshot.nextTutorialId)"
        >
          {{ t.training.nextLesson }}
        </button>
        <button type="button" :class="{ primary: !grade.passed }" @click="emit('replay')">
          {{ grade.passed ? t.training.replay : t.training.tryAgain }}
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
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: #080d13b8;
  backdrop-filter: blur(4px);
}
.summary-card {
  width: min(440px, 100%);
  max-height: calc(100vh - 32px);
  overflow: auto;
  padding: 22px 24px;
  border-radius: 16px;
  border: 1px solid #2e4256;
  background: #0d141c;
  color: #eef3f7;
  font: 15px/1.4 Barlow, system-ui, sans-serif;
  text-align: center;
}
.score-ring {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 74px;
  height: 74px;
  margin: 0 auto 10px;
  border-radius: 50%;
  border: 3px solid #ff8a3d;
  background: #ff8a3d20;
  color: #ffb178;
}
.score-ring.passed {
  border-color: #5ee07e;
  background: #5ee07e22;
  color: #7ef09a;
}
.pct {
  font: 700 26px/1 'Barlow Condensed', Barlow, system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
}
h2 {
  margin: 0;
  font: 700 28px/1.2 'Barlow Condensed', Barlow, system-ui, sans-serif;
}
.lesson {
  margin: 4px 0 8px;
  color: #a9bac9;
}
.needed {
  margin: 0 0 12px;
  font-size: 13px;
  color: #ffb178;
}
.stats {
  display: flex;
  justify-content: center;
  gap: 18px;
  margin-bottom: 6px;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: #d6e1eb;
}
.bests {
  display: flex;
  justify-content: center;
  gap: 14px;
  margin-bottom: 14px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #8fd4ff;
}
.breakdown {
  list-style: none;
  margin: 0 0 16px;
  padding: 10px 14px;
  border-radius: 10px;
  background: #131e2a;
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
  font-size: 14px;
}
.breakdown li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.breakdown .label { color: #b7c6d4; }
.breakdown .pts { font-weight: 600; font-variant-numeric: tabular-nums; color: #ffb178; }
.breakdown .pts.full { color: #7ef09a; }
.achievements {
  list-style: none;
  margin: 0 0 16px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.achievements li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid #44664f;
  background: #13241b;
}
.achievements .tag {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #7ef09a;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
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
button.primary {
  border-color: #ff8a3d;
  background: #ff8a3d;
  color: #1a0d02;
  font-weight: 700;
}
</style>
