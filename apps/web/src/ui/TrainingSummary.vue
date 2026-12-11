<script setup lang="ts">
import { computed } from 'vue';
import type { AchievementSpec } from '@f-light/core/achievements';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';

const props = defineProps<{
  snapshot: TrainingSnapshot;
  unlocked: readonly AchievementSpec[];
}>();

const emit = defineEmits<{
  replay: [];
  next: [tutorialId: string];
  menu: [];
}>();

const lessonName = computed(() =>
  t.tutorials[props.snapshot.tutorialId as keyof typeof t.tutorials]?.name ?? props.snapshot.tutorialId);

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
  <div class="summary-backdrop" role="dialog" aria-modal="true" :aria-label="t.training.lessonComplete">
    <div class="summary-card">
      <div class="badge">✓</div>
      <h2>{{ t.training.lessonComplete }}</h2>
      <p class="lesson">{{ lessonName }}</p>

      <div class="stats">
        <span>{{ t.training.elapsed(snapshot.elapsed.toFixed(1)) }}</span>
        <span>{{ t.training.attempts(snapshot.attempts) }}</span>
      </div>

      <ul v-if="unlocked.length" class="achievements">
        <li v-for="a in unlocked" :key="a.id">
          <span class="tag">{{ t.training.achievementUnlocked }}</span>
          <b>{{ achievementLabel(a) }}</b>
        </li>
      </ul>

      <div class="buttons">
        <button
          v-if="snapshot.nextTutorialId"
          type="button"
          class="primary"
          @click="emit('next', snapshot.nextTutorialId)"
        >
          {{ t.training.nextLesson }}
        </button>
        <button type="button" @click="emit('replay')">{{ t.training.replay }}</button>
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
  width: min(420px, 100%);
  padding: 24px;
  border-radius: 16px;
  border: 1px solid #2e4256;
  background: #0d141c;
  color: #eef3f7;
  font: 15px/1.4 Barlow, system-ui, sans-serif;
  text-align: center;
}
.badge {
  width: 52px;
  height: 52px;
  margin: 0 auto 10px;
  border-radius: 99px;
  background: #5ee07e26;
  color: #7ef09a;
  font: 700 28px/52px Barlow, system-ui, sans-serif;
}
h2 {
  margin: 0;
  font: 700 28px/1.2 'Barlow Condensed', Barlow, system-ui, sans-serif;
}
.lesson {
  margin: 4px 0 14px;
  color: #a9bac9;
}
.stats {
  display: flex;
  justify-content: center;
  gap: 18px;
  margin-bottom: 16px;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: #d6e1eb;
}
.achievements {
  list-style: none;
  margin: 0 0 18px;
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
