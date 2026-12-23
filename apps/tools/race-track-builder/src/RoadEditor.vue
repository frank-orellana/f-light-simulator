<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { RaceTrack } from '@f-light/core/race/track';
import type { Vec3 } from '@f-light/core/math';
import type { RoadPiece, RoadPoint } from '@f-light/core/props';
import { localId, onMap } from './scopes';
import { addRoad, editRoad, findPoint, insertPoint, moveRoad, pointId, removeRoad, ROAD_KINDS, width, type RoadKind } from './roads';
import type { Viewport } from './viewport';
import { t } from './i18n';

const props = defineProps<{
  track: RaceTrack;
  /** The road point picked (roads.ts, pointId); null: something else, or nothing. */
  picked: string | null;
  /** New roads belong to the map, not to this race. */
  shared: boolean;
  view: Viewport | undefined;
  /** No course is open: every road is the map's. */
  mapOnly: boolean;
}>();
/** Moving a point moves its whole road. */
const whole = defineModel<boolean>('whole', { required: true });
/** pick: a road point (null: none); look: and centre the camera on it. scope: the road belongs to the map, or to this race. */
const emit = defineEmits<{ edit: [RaceTrack]; pick: [id: string | null, look: boolean]; scope: [shared: boolean] }>();
const labels = computed(() => t.builder.roads);
const roads = computed(() => props.track.scenery?.roads ?? []);
const found = computed(() => (props.picked ? findPoint(props.track, props.picked) : undefined));
const road = computed(() => found.value?.road);
const index = computed(() => found.value?.index ?? 0);
const point = computed(() => found.value?.point);
const kind = ref<RoadKind>(ROAD_KINDS[0]);
const invalid = ref(false);
const degrees = 180 / Math.PI;
const groundAt = (x: number, z: number) => props.view?.groundAt(x, z) ?? 0;
watch(() => [props.picked, props.track], () => { invalid.value = false; });
const nameOf = (r: RoadPiece) => `${localId(r.id)} · ${onMap(r.id) ? t.builder.props.map : t.builder.props.race}`;

/** Applies a change, then picks a point; a broken shape changes nothing and says so. */
function change(make: () => RaceTrack, pick: () => string | null, look = true) {
  invalid.value = false;
  try {
    const next = make();
    emit('edit', next);
    emit('pick', pick(), look);
  } catch {
    invalid.value = true;
  }
}
const apply = (points: RoadPoint[], i: number) => {
  const r = road.value!;
  change(() => editRoad(props.track, r, { points }), () => pointId(r.id, i));
};
function create() {
  if (!props.view) return;
  const { view } = props;
  let id = '';
  change(() => {
    const made = addRoad(props.track, kind.value, props.shared, view.target(), view.facing(), groundAt);
    id = made.id;
    return made.track;
  }, () => pointId(id, 1));
}
function setClosed(event: Event) {
  const input = event.target as HTMLInputElement;
  const r = road.value!, i = index.value;
  change(() => editRoad(props.track, r, { closed: input.checked }), () => pointId(r.id, i), false);
  if (invalid.value) input.checked = !!r.closed;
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
  if (whole.value && typeof field === 'number') {
    const r = road.value!, i = index.value;
    const delta: Vec3 = [0, 0, 0];
    delta[field] = value - current.position[field];
    change(() => moveRoad(props.track, r, delta, 0, current.position, groundAt), () => pointId(r.id, i));
  } else apply(road.value!.points.map((p, i) => i === index.value ? next : p), index.value);
  if (invalid.value) input.value = String(field === 'width' ? width(road.value!, current)
    : field === 'bank' ? Number(((current.bank ?? 0) * degrees).toFixed(5)) : current.position[field]);
}
</script>

<template>
  <section>
    <h2 :title="labels.tip">{{ labels.title }}</h2>
    <label :title="labels.kindTip">{{ labels.kind }}
      <select v-model="kind" :title="labels.kindTip">
        <option v-for="k in ROAD_KINDS" :key="k" :value="k">{{ labels.kinds[k] }}</option>
      </select>
    </label>
    <button :title="labels.createTip" @click="create">{{ labels.create }}</button>
    <label v-if="roads.length" :title="labels.chooseTip">{{ labels.road }}
      <select :value="road?.id ?? ''" :title="labels.chooseTip"
        @change="emit('pick', ($event.target as HTMLSelectElement).value ? pointId(($event.target as HTMLSelectElement).value, 0) : null, true)">
        <option value="">{{ labels.choose }}</option>
        <option v-for="r in roads" :key="r.id" :value="r.id">{{ nameOf(r) }}</option>
      </select>
    </label>
    <template v-if="road && point">
      <p class="hint">{{ onMap(road.id) ? labels.tip : t.builder.props.raceTip }} {{ labels.drag }}</p>
      <label :title="labels.scopeTip">{{ t.builder.props.visibility }}
        <select :value="onMap(road.id) ? 'map' : 'race'" :disabled="mapOnly" :title="labels.scopeTip"
          @change="emit('scope', ($event.target as HTMLSelectElement).value === 'map')">
          <option value="race" :title="t.builder.props.raceTip">{{ t.builder.props.race }}</option>
          <option value="map" :title="t.builder.props.mapTip">{{ t.builder.props.map }}</option>
        </select>
      </label>
      <label class="check" :title="labels.wholeTip"><input v-model="whole" type="checkbox"> {{ labels.whole }}</label>
      <label :title="labels.focus">{{ labels.point }}
        <select :value="index" :title="labels.focus" @change="emit('pick', pointId(road.id, Number(($event.target as HTMLSelectElement).value)), true)">
          <option v-for="(_, i) in road.points" :key="i" :value="i" :title="labels.focus">{{ i + 1 }} / {{ road.points.length }}</option>
        </select>
      </label>
      <button :title="labels.focus" @click="emit('pick', picked, true)">{{ labels.center }}</button>
      <div class="xyz">
        <label v-for="(axis, i) in labels.axes" :key="axis" :title="labels.position">{{ axis }}
          <input type="number" step="any" :title="labels.position" :value="point.position[i]" @change="update($event, i)" />
        </label>
      </div>
      <div class="xyz">
        <label :title="labels.bankTip">{{ labels.bank }}
          <input type="number" step="any" min="-45" max="45" :title="labels.bankTip" :value="Number(((point.bank ?? 0) * degrees).toFixed(5))" @change="update($event, 'bank')" />
        </label>
        <label :title="labels.widthTip">{{ labels.width }}
          <input type="number" step="any" :title="labels.widthTip" :value="width(road, point)" @change="update($event, 'width')" />
        </label>
      </div>
      <label class="check" :title="labels.closedTip">
        <input type="checkbox" :checked="!!road.closed" :disabled="!road.closed && road.points.length < 3" @change="setClosed">
        {{ labels.closed }}
      </label>
      <div class="buttons">
        <button :title="labels.addTip" @click="apply(insertPoint(road, index, groundAt), index + 1)">{{ labels.add }}</button>
        <button :title="labels.removeTip" :disabled="road.points.length <= (road.closed ? 3 : 2)"
          @click="apply(road.points.filter((_, i) => i !== index), Math.max(0, index - 1))">{{ labels.remove }}</button>
        <button class="danger" :title="labels.deleteTip" @click="change(() => removeRoad(track, road!), () => null, false)">{{ labels.delete }}</button>
      </div>
    </template>
    <p v-if="invalid" role="alert" :title="labels.error">{{ labels.error }}</p>
  </section>
</template>

<style scoped src="./panels.css"></style>
