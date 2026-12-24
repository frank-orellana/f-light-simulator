<script setup lang="ts">
// The review before a release: the race and the map's scenery, each with a tick, what it changes
// in the game and what the checks found (docs/CONTENT_RELEASES.md).
import type { TrackIssue } from '@f-light/core/editor/checks';
import type { TrackProblem } from '@f-light/core/race/check';
import { computed, onMounted, ref } from 'vue';
import { t } from './i18n';
import { modelName } from './i18n/modelNames';
import type { Moved } from './moves';
import type { Changes, RaceCheck } from './release';
import ReviewProblems, { type ReviewRow } from './ReviewProblems.vue';

export type Part = 'race' | 'scenery';
const props = defineProps<{
  ticks: Record<Part, boolean>;
  /** The parts with changes to save first. */
  unsaved: Record<Part, boolean>;
  /** null: nothing of it to release. stop: why it cannot go now. check: null when it is not ticked. */
  race: { id: string; stop: 'stale' | 'issues' | 'tied' | null; issues: TrackIssue[]; changes: Changes; check: RaceCheck | null } | null;
  /** tiedTo: the race it goes with. checks: the released races on it. lost: removed buildings that are not in the place any more. */
  scenery: { map: string; stop: 'stale' | 'elsewhere' | 'tied' | null; tiedTo: string | null; changes: Changes; checks: ReviewRow[]; lost: number } | null;
  /** What moved between the two, which ties them. */
  moved: Moved[];
}>();
const emit = defineEmits<{
  tick: [part: Part, on: boolean]; release: []; close: []; compare: []; open: [id: string];
  show: [id: string, problem: TrackProblem]; issue: [issue: TrackIssue];
}>();
const tb = computed(() => t.builder);
const labels = computed(() => t.builder.review);
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());

const raceRow = computed<ReviewRow[]>(() => (props.race?.check ? [{ id: props.race.id, problems: props.race.check.problems, olderCopy: false }] : []));
const blocked = computed(() => [...raceRow.value, ...(props.scenery?.checks ?? [])].some((row) => row.problems.some((p) => p.level === 'error')));
const chosen = computed(() => (props.ticks.race && props.ticks.scenery ? 'both' : props.ticks.race ? 'race' : props.ticks.scenery ? 'scenery' : 'none'));
const applyTip = computed(() => (chosen.value === 'none' ? labels.value.pickOne : blocked.value ? labels.value.blockedTip : labels.value.tip));

function changesText(c: Changes): string {
  if (c.fresh) return labels.value.fresh;
  const lines = (['gates', 'objects', 'roads', 'removed'] as const).flatMap((what) => (c[what] ? [labels.value.changes[what](c[what])] : []));
  if (c.rules) lines.push(labels.value.rules);
  return lines.join(' ') || labels.value.same;
}
/** "2 × Kerb, Footpath": what moved one way. */
function names(toRace: boolean): string {
  const count = new Map<string, number>();
  for (const m of props.moved) if (m.toRace === toRace) count.set(m.kind, (count.get(m.kind) ?? 0) + 1);
  return [...count].map(([kind, n]) => (n > 1 ? `${n} × ${modelName(kind)}` : modelName(kind))).join(', ');
}
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
const issueWhere = (i: TrackIssue) => (i.gate ? tb.value.gate(i.gate) + ': ' : i.slot ? tb.value.slot(i.slot) + ': ' : '');
const issueText = (i: TrackIssue) => (i.code === 'invalid' ? tb.value.issues.invalid(i.detail ?? '') : tb.value.issues[i.code]);
</script>

<template>
  <dialog ref="dialog" class="review" aria-labelledby="review-heading" @close="emit('close')">
    <h2 id="review-heading">{{ labels.title }}</h2>
    <p v-if="!race && !scenery">{{ labels.nothing }}</p>
    <p v-if="names(true)" class="tie">{{ labels.toRace(names(true)) }}</p>
    <p v-if="names(false)" class="tie">{{ labels.toMap(names(false)) }}</p>

    <section v-if="race" class="part">
      <label class="check" :title="labels.tickTip">
        <input type="checkbox" :checked="ticks.race" :disabled="!!race.stop" @change="emit('tick', 'race', checked($event))">
        <b>{{ tb.track }} · {{ race.id }}</b>
      </label>
      <p v-if="race.stop !== 'stale'">{{ changesText(race.changes) }}</p>
      <template v-if="race.stop">
        <p class="dirty">{{ labels.stops[race.stop] }}
          <button v-if="race.stop === 'stale'" :title="tb.compare.openTip" @click="emit('compare')">{{ tb.compare.open }}</button></p>
        <ul v-if="race.stop === 'issues'" class="issues">
          <li v-for="(i, n) in race.issues" :key="n" class="error">
            <span>{{ issueWhere(i) }}{{ issueText(i) }}</span>
            <button v-if="i.gate || i.slot" :title="labels.showTip" @click="emit('issue', i)">{{ labels.show }}</button>
          </li>
        </ul>
      </template>
      <p v-if="race.check?.needsDraft" class="dirty">{{ labels.needsDraft }}</p>
      <p v-if="race.check?.breaksLater" class="dirty">{{ labels.breaksLater }}</p>
      <ReviewProblems :rows="raceRow" @show="(id, p) => emit('show', id, p)" />
      <p v-if="!ticks.race" class="hint">{{ labels.stays }}</p>
    </section>

    <section v-if="scenery" class="part">
      <label class="check" :title="labels.tickTip">
        <input type="checkbox" :checked="ticks.scenery" :disabled="!!scenery.stop" @change="emit('tick', 'scenery', checked($event))">
        <b>{{ tb.mapScenery }} · {{ scenery.map }}</b>
      </label>
      <p v-if="scenery.stop !== 'stale'">{{ changesText(scenery.changes) }}</p>
      <p v-if="scenery.lost" class="hint">{{ labels.lost(scenery.lost) }}</p>
      <p v-if="scenery.stop" class="dirty">
        {{ scenery.stop === 'elsewhere' ? tb.props.paired(scenery.tiedTo ?? '') : labels.stops[scenery.stop] }}
        <button v-if="scenery.stop === 'stale'" :title="tb.compare.openTip" @click="emit('compare')">{{ tb.compare.open }}</button>
        <button v-if="scenery.stop === 'elsewhere'" :title="tb.tips.track" @click="emit('open', scenery.tiedTo ?? '')">{{ labels.openRace(scenery.tiedTo ?? '') }}</button>
      </p>
      <template v-if="ticks.scenery">
        <p class="hint">{{ labels.everyRace }}</p>
        <ReviewProblems :rows="scenery.checks" @show="(id, p) => emit('show', id, p)" />
      </template>
      <p v-else class="hint">{{ labels.stays }}</p>
    </section>

    <template v-if="race || scenery">
      <p v-if="unsaved.race || unsaved.scenery">{{ labels.savesFirst(unsaved.race, unsaved.scenery) }}</p>
      <p class="hint">{{ labels.tip }}</p>
    </template>
    <button autofocus :title="labels.cancelTip" @click="emit('close')">{{ race || scenery ? labels.cancel : labels.close }}</button>
    <button v-if="race || scenery" class="primary" :title="applyTip" :disabled="chosen === 'none' || blocked" @click="emit('release')">{{ labels.apply[chosen] }}</button>
  </dialog>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.part { margin: 12px 0; padding: 10px 12px; border: 1px solid #2c3d4e; border-radius: 8px; }
.part p { margin: 4px 0; }
.part label { margin: 0; color: inherit; font-size: inherit; }
.tie { padding: 6px 10px; border-radius: 6px; background: #1d3550; color: #9fd4ff; }
.issues li { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 4px 0; }
</style>
