<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { RaceTrack } from '@f-light/core/race/track';
import type { RoadPoint } from '@f-light/core/props';
import type { Vec3 } from '@f-light/core/math';
import { localId, onMap } from './scopes';
import { editRoad, insertPoint, width } from './roads';
import { t } from './i18n';

const props = defineProps<{ track: RaceTrack }>();
const emit = defineEmits<{ edit: [RaceTrack]; focus: [Vec3] }>();
const labels = computed(() => t.builder.roads);
const roads = computed(() => props.track.scenery?.roads.filter(r => onMap(r.id)) ?? []);
const id = ref('');
const road = computed(() => roads.value.find(r => r.id === id.value));
const index = ref(0);
const point = computed(() => road.value?.points[index.value]);
const invalid = ref(false);
const degrees = 180 / Math.PI;
watch(road, r => {
  invalid.value = false;
  index.value = r ? Math.min(index.value, r.points.length - 1) : 0;
});
function focus(i: number) {
  invalid.value = false;
  index.value = i;
  if (point.value) emit('focus', point.value.position);
}
function apply(points: RoadPoint[], i: number) {
  try {
    const next = editRoad(props.track, road.value!, points);
    invalid.value = false;
    index.value = i;
    emit('edit', next);
    emit('focus', points[i].position);
  } catch {
    invalid.value = true;
  }
}
function update(event: Event, field: number | 'bank' | 'width') {
  const input = event.target as HTMLInputElement;
  const value = input.valueAsNumber;
  const current = point.value!;
  const next = { ...current };
  if (field === 'bank') next.bank = value / degrees;
  else if (field === 'width') next.width = value;
  else {
    next.position = [...current.position];
    next.position[field] = value;
  }
  apply(road.value!.points.map((p, i) => i === index.value ? next : p), index.value);
  if (invalid.value) input.value = String(field === 'width' ? width(road.value!, current)
    : field === 'bank' ? Number(((current.bank ?? 0) * degrees).toFixed(5)) : current.position[field]);
}
</script>

<template>
  <section v-if="roads.length">
    <label :title="labels.tip">{{ labels.title }}
      <select v-model="id" :title="labels.tip" @change="focus(0)">
        <option value="" :title="labels.tip">{{ labels.choose }}</option>
        <option v-for="r in roads" :key="r.id" :value="r.id" :title="labels.tip">{{ localId(r.id) }}</option>
      </select>
    </label>
    <template v-if="road && point">
      <p class="hint" :title="labels.tip">{{ labels.tip }}</p>
      <label :title="labels.focus">{{ labels.point }}
        <select :value="index" :title="labels.focus" @change="focus(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="(_, i) in road.points" :key="i" :value="i" :title="labels.focus">{{ i + 1 }} / {{ road.points.length }}</option>
        </select>
      </label>
      <button :title="labels.focus" @click="focus(index)">{{ labels.center }}</button>
      <label v-for="(axis, i) in labels.axes" :key="axis" :title="labels.position">{{ axis }}
        <input type="number" step="any" :title="labels.position" :value="point.position[i]" @change="update($event, i)" />
      </label>
      <label :title="labels.bankTip">{{ labels.bank }}
        <input type="number" step="any" min="-45" max="45" :title="labels.bankTip" :value="Number(((point.bank ?? 0) * degrees).toFixed(5))" @change="update($event, 'bank')" />
      </label>
      <label :title="labels.widthTip">{{ labels.width }}
        <input type="number" step="any" :title="labels.widthTip" :value="width(road, point)" @change="update($event, 'width')" />
      </label>
      <button :title="labels.addTip" :disabled="!road.closed && index === road.points.length - 1"
        @click="apply(insertPoint(road, index), index + 1)">{{ labels.add }}</button>
      <button :title="labels.removeTip" :disabled="road.points.length <= (road.closed ? 3 : 2)"
        @click="apply(road.points.filter((_, i) => i !== index), Math.max(0, index - 1))">{{ labels.remove }}</button>
      <p v-if="invalid" role="alert" :title="labels.error">{{ labels.error }}</p>
    </template>
  </section>
</template>
