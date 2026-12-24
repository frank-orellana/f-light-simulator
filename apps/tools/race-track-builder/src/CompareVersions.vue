<script setup lang="ts">
// Your version beside one released or saved elsewhere since (merge.ts): what each side changed, and
// a choice where both did. Docs: docs/CONTENT_RELEASES.md, "Changed elsewhere".
import type { BuildingKind } from '@f-light/core/buildings';
import type { MapObject, RoadPiece } from '@f-light/core/props';
import type { CourseStep, RaceGate, StartSlot } from '@f-light/core/race/track';
import { computed, onMounted, ref } from 'vue';
import { t } from './i18n';
import { modelName } from './i18n/modelNames';
import { sideOf, type Choices, type Difference, type Side } from './merge';

/** released: against the released version; else against one saved meanwhile. */
export interface Compared { part: 'race' | 'scenery'; name: string; released: boolean; differences: Difference[] }
const props = defineProps<{ parts: Compared[]; choices: Record<Compared['part'], Choices> }>();
const emit = defineEmits<{ choose: [part: Compared['part'], keys: string[], side: Side]; show: [part: Compared['part'], d: Difference]; apply: []; close: [] }>();
const tb = computed(() => t.builder);
const labels = computed(() => t.builder.compare);
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());

const GROUPS = ['both', 'mine', 'theirs'] as const;
const by = (part: Compared, who: Difference['by']) => part.differences.filter((d) => d.by === who);
const waiting = computed(() => props.parts.some((p) => p.differences.some((d) => !sideOf(d, props.choices[p.part]))));

type Item = Partial<RaceGate & StartSlot & Omit<MapObject, 'kind'> & Omit<RoadPiece, 'kind'>> & { kind?: string };
const itemOf = (d: Difference) => (d.mine ?? d.theirs ?? d.was) as Item;
function nameOf(d: Difference): string {
  if (d.what === 'gate') return tb.value.gate(d.id);
  if (d.what === 'slot') return tb.value.slot(d.id);
  if (d.what === 'field') return d.id === 'sequence' ? tb.value.course : tb.value.settingFields[d.id as 'laps'];
  if (d.what === 'building') return `${tb.value.building.kinds[itemOf(d).kind as BuildingKind]} · ${d.id}`;
  return `${modelName(itemOf(d).kind ?? '')} · ${d.id}`;
}
/** A setting's value in words. */
function valueOf(field: string, v: unknown): string {
  if (field === 'sequence') return labels.value.steps((v as CourseStep[] | undefined)?.length ?? 0);
  if (typeof v === 'boolean') return v ? labels.value.on : labels.value.off;
  if (v === undefined || (Array.isArray(v) && !v.length)) return labels.value.none;
  const named = (tb.value.options as Record<string, Record<string, string>>)[field]?.[String(v)];
  return named ?? (Array.isArray(v) ? v.join(', ') : String(v));
}
function changesOf(a: Item, b: Item): string {
  const differs = (...keys: (keyof Item)[]) => keys.some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  const words = labels.value.changed;
  const list: string[] = [];
  if (a.position && b.position && differs('position')) list.push(words.moved(Math.hypot(...a.position.map((v, i) => v - b.position![i])).toFixed(1)));
  if (differs('heading', 'pitch', 'roll')) list.push(words.turned);
  if (differs('scale', 'bend', 'width', 'height')) list.push(words.size);
  if (differs('kind')) list.push(words.kind);
  if (differs('points', 'closed')) list.push(words.path);
  return list.join(', ') || words.other;
}
/** What a side did with it: against the version both began from, or, not knowing it, the other side. */
function sideText(d: Difference, side: Side): string {
  if (d.what === 'field') return valueOf(d.id, d[side]);
  if (d.what === 'building') return d[side] ? labels.value.takenAway : labels.value.standing;
  const now = d[side] as Item | undefined, other = d[side === 'mine' ? 'theirs' : 'mine'] as Item | undefined;
  const from = (d.was ?? (now && other && side === 'mine' ? other : undefined)) as Item | undefined;
  if (!now) return d.was ? labels.value.removed : labels.value.missing;
  if (!from) return other ? labels.value.there : labels.value.added;
  return JSON.stringify(from) === JSON.stringify(now) ? labels.value.same : changesOf(from, now);
}
const theirName = (part: Compared) => (part.released ? labels.value.theirs : labels.value.theirsSaved);
const choose = (part: Compared, list: Difference[], side: string) => emit('choose', part.part, list.map((d) => d.key), side as Side);
</script>

<template>
  <dialog ref="dialog" class="review compare" aria-labelledby="compare-heading" @close="emit('close')">
    <h2 id="compare-heading">{{ labels.title }}</h2>
    <section v-for="p in parts" :key="p.part" class="part">
      <b>{{ p.part === 'race' ? tb.track : tb.mapScenery }} · {{ p.name }}</b>
      <p>{{ p.released ? labels.released : labels.saved }}</p>
      <p v-if="!p.differences.length" class="hint">{{ labels.equal }}</p>
      <template v-for="who in GROUPS" :key="who">
        <details v-if="by(p, who).length" :open="who === 'both'">
          <summary :class="{ dirty: who === 'both' }">{{ labels.groups[who](by(p, who).length) }}</summary>
          <p v-if="who === 'both' && by(p, who).length > 1" class="buttons">
            <button :title="labels.allTip" @click="choose(p, by(p, who), 'mine')">{{ labels.allMine }}</button>
            <button :title="labels.allTip" @click="choose(p, by(p, who), 'theirs')">{{ labels.allTheirs }}</button>
          </p>
          <ul class="issues">
            <li v-for="d in by(p, who)" :key="d.key">
              <span class="name">{{ nameOf(d) }}
                <small class="hint">{{ labels.mine }}: {{ sideText(d, 'mine') }} · {{ theirName(p) }}: {{ sideText(d, 'theirs') }}</small></span>
              <select :value="sideOf(d, choices[p.part]) ?? ''" :aria-label="nameOf(d)" :title="labels.sideTip" @change="choose(p, [d], ($event.target as HTMLSelectElement).value)">
                <option v-if="!sideOf(d, choices[p.part])" value="" disabled>{{ labels.choose }}</option>
                <option value="mine">{{ labels.mine }}</option>
                <option value="theirs">{{ theirName(p) }}</option>
              </select>
              <button v-if="d.what !== 'field'" :title="labels.showTip" @click="emit('show', p.part, d)">{{ tb.review.show }}</button>
            </li>
          </ul>
        </details>
      </template>
    </section>
    <p class="hint">{{ labels.after }}</p>
    <button :title="labels.laterTip" @click="emit('close')">{{ tb.review.cancel }}</button>
    <button class="primary" :disabled="waiting" :title="waiting ? labels.waiting : labels.after" @click="emit('apply')">{{ labels.apply }}</button>
  </dialog>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.compare { width: min(720px, 90vw); }
.part { margin: 12px 0; padding: 10px 12px; border: 1px solid #2c3d4e; border-radius: 8px; }
.part p { margin: 4px 0; }
summary { cursor: pointer; margin: 6px 0; }
.issues li { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; padding: 3px 0; }
.name { flex: 1 1 260px; }
.name small { display: block; }
.issues select { flex: 0 1 130px; min-width: 0; }
</style>
