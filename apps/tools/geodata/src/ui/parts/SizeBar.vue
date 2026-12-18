<script setup lang="ts">
// A build's size by part against the place's download budget (always visible: design rules).
import { computed } from 'vue';
import { t } from '../../i18n/index.ts';
import type { PlaceFile } from '../types.ts';
import { mb } from '../util.ts';

const props = defineProps<{ files: PlaceFile[]; budgetMb: number; overridden?: boolean }>();
const PARTS = [
  { key: 'photos', colour: '#2563eb', test: (p: string) => /\.(jpe?g|webp|png|ktx2)$/i.test(p) || p.startsWith('tiles/imagery') },
  { key: 'scenery', colour: '#16a34a', test: (p: string) => /^(trees|buildings)\b/.test(p) },
  { key: 'terrain', colour: '#a16207', test: (p: string) => p.startsWith('terrain') || p.startsWith('tiles/terrain') },
  { key: 'other', colour: '#475569', test: () => true },
] as const;
const parts = computed(() => {
  const sums = PARTS.map((p) => ({ ...p, bytes: 0 }));
  for (const f of props.files) sums.find((p) => p.test(f.path))!.bytes += f.bytes;
  return sums.filter((p) => p.bytes > 0);
});
const total = computed(() => props.files.reduce((n, f) => n + f.bytes, 0));
const scale = computed(() => Math.max(total.value, props.budgetMb * 1e6) || 1);
const over = computed(() => props.budgetMb > 0 && total.value > props.budgetMb * 1e6);
</script>

<template>
  <div class="budget">
    <div class="row" style="justify-content:space-between">
      <b :class="{ 'warn-text': over }">{{ mb(total) }} MB</b>
      <span class="small muted">
        {{ budgetMb > 0 ? t.size.of(budgetMb) : t.size.noLimit }}
        <span v-if="overridden" class="tag edit" :data-tip="t.size.overrideTip">{{ t.size.override }}</span>
      </span>
    </div>
    <div class="track"><i v-for="p in parts" :key="p.key" :style="{ width: `${(p.bytes / scale) * 100}%`, background: p.colour }"></i></div>
    <div class="lg"><span v-for="p in parts" :key="p.key" :style="{ '--c': p.colour }">{{ t.size.parts[p.key] }} {{ mb(p.bytes) }}</span></div>
    <div v-if="over" class="small warn-text" style="margin-top:6px">{{ t.size.over(mb(total - budgetMb * 1e6)) }}</div>
  </div>
</template>
