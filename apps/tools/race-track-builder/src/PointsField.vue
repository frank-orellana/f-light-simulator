<script setup lang="ts">
// A list of points, a row each: a tube's path, a plate's outline, a turned part's profile.
import { computed } from 'vue';
import { t } from './i18n';

const props = defineProps<{ label: string; tip: string; points: readonly (readonly number[])[]; least: number }>();
const emit = defineEmits<{ change: [points: number[][]] }>();
const tm = computed(() => t.model);
const copy = () => props.points.map((p) => [...p]);

function set(i: number, axis: number, e: Event) {
  const v = (e.target as HTMLInputElement).valueAsNumber, next = copy();
  // Empty: 0, as elsewhere.
  next[i][axis] = Number.isFinite(v) ? v : 0;
  emit('change', next);
}
/** A new point halfway to the next one; after the last, as far again; beside the only one, the same again. */
function add(i: number) {
  const next = copy(), p = next[i], q = next[i + 1] ?? p.map((v, k) => 3 * v - 2 * (next[i - 1] ?? p)[k]);
  next.splice(i + 1, 0, p.map((v, k) => Math.round((v + q[k]) * 500) / 1000));
  emit('change', next);
}
</script>

<template>
  <div class="points" :title="tip">
    <span class="hint">{{ label }}</span>
    <div v-for="(p, i) in points" :key="i" class="xyz" :class="{ many: p.length > 3 }">
      <input v-for="(v, axis) in p" :key="axis" type="number" step="0.01" :value="v" :aria-label="`${label} ${i + 1}`" @change="set(i, axis, $event)">
      <button :title="tm.tips.addPoint" @click="add(i)">+</button>
      <button :title="tm.tips.removePoint" :disabled="points.length <= least" @click="emit('change', copy().filter((_, k) => k !== i))">✕</button>
    </div>
  </div>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.points { margin-bottom: 8px; }
.xyz { margin-top: 3px; }
/* Five numbers in a row still show their digits. */
.many { gap: 2px; }
.many input { padding: 4px 2px; font-size: 11px; appearance: textfield; }
.many input::-webkit-inner-spin-button { display: none; }
.many button { padding: 4px 5px; }
</style>
