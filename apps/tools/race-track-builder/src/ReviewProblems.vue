<script setup lang="ts">
// What the release check found in each course: what is wrong, what to do, and a way there.
import type { TrackProblem } from '@f-light/core/race/check';
import { computed } from 'vue';
import { t } from './i18n';

export interface ReviewRow {
  id: string;
  problems: TrackProblem[];
  /** The released course was checked, and opening it shows a draft that may differ. */
  olderCopy: boolean;
}
defineProps<{ rows: ReviewRow[] }>();
const emit = defineEmits<{ show: [id: string, problem: TrackProblem] }>();
const labels = computed(() => t.builder.review);

const count = (row: ReviewRow, level: TrackProblem['level']) => row.problems.filter((p) => p.level === level).length;
/** Errors first. */
const sorted = (row: ReviewRow) => [...row.problems].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'));
const where = (p: TrackProblem) => (p.slot ? t.builder.slot(p.slot) : p.gate ? t.builder.gate(p.gate) : '');
function text(p: TrackProblem) {
  const { things, namedGate, start, problems } = labels.value;
  // On a leg `other` is the gate before; elsewhere it is what is in the way.
  const leg = p.code === 'detour' || p.code === 'unreachable';
  const known = p.hit && p.hit in things ? things[p.hit as keyof typeof things] : things.other;
  const { what, fix } = problems[p.code]({
    thing: p.hit === 'gate' && p.other && !leg ? namedGate(p.other) : known,
    blocked: !!p.hit,
    from: leg && p.other ? namedGate(p.other) : start,
    other: p.other ?? '',
    metres: (p.value ?? 0).toFixed(1),
  });
  // After a gate's name it goes on; alone it starts the sentence.
  return { what: where(p) ? what : what[0].toUpperCase() + what.slice(1), fix };
}
</script>

<template>
  <section v-for="row in rows" :key="row.id" class="course">
    <b :title="labels.checkTip" :class="{ dirty: count(row, 'error') }">{{ row.id }} · {{
      count(row, 'error') ? labels.blocked(count(row, 'error')) : labels.checked(count(row, 'warning')) }}</b>
    <p v-if="row.problems.length && row.olderCopy" class="hint">{{ labels.olderCopy }}</p>
    <ul v-if="row.problems.length" class="issues">
      <li v-for="(p, n) in sorted(row)" :key="n" :class="p.level">
        <div><b v-if="where(p)">{{ where(p) }}: </b>{{ text(p).what }} <span class="hint">{{ text(p).fix }}</span></div>
        <button v-if="where(p) || p.at" :title="labels.showTip" @click="emit('show', row.id, p)">{{ labels.show }}</button>
      </li>
    </ul>
  </section>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.course { margin: 8px 0; }
.issues li { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 4px 0; }
.issues button { flex: none; }
</style>
