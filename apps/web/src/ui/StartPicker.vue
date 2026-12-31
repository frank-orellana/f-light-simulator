<script setup lang="ts">
// Where a free flight starts (core starts.ts): the map from above with its named places, which are also in a list for
// keys and controllers, and for RC aircraft a tap anywhere on it, off the water.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { flyingArea, type FieldMap } from '@f-light/core/map';
import { chosenStart, onMap, startPoints, startsAnywhere, usualStart, type StartChoice, type StartKind } from '@f-light/core/starts';
import { t } from '../i18n';
import { reportAsyncError } from '../platform/errors';
import { resolveMap, tilesOf, type ResolvedPlaceEntry } from '../platform/places';
import { startName } from './startName';
import { createStartMap, type MapView } from './startMap';

const props = defineProps<{ map: string; kind: StartKind; places: readonly ResolvedPlaceEntry[] }>();
const start = defineModel<StartChoice | undefined>({ required: true });
const emit = defineEmits<{ done: [] }>();

const canvas = ref<HTMLCanvasElement>(), field = shallowRef<FieldMap>(), wet = ref(false), failed = ref(false);
const size = ref({ w: 1, h: 1 }), view = ref<MapView>({ x: 0, z: 0, scale: 10 });
let picture: ReturnType<typeof createStartMap> | undefined, resized: ResizeObserver | undefined, gone = false;

const points = computed(() => (field.value ? startPoints(field.value, props.kind) : []));
const anywhere = computed(() => startsAnywhere(props.kind));
const own = computed(() => (start.value && 'at' in start.value ? start.value : undefined));
/** Where it starts now, chosen or usual. */
const at = computed(() => {
  const map = field.value;
  if (!map) return undefined;
  const a = chosenStart(map, props.kind, start.value) ?? usualStart(map, props.kind) ?? { position: map.start, heading: map.startHeading };
  return { x: a.position[0], z: a.position[2], heading: a.heading };
});

/** Metres a pixel: from a house filling the view to all of the flying area. */
const CLOSEST = 0.15, NEAR = 3;
function show(next: MapView) {
  const map = field.value;
  if (!map) return;
  const { x0, x1, z0, z1 } = flyingArea(map);
  const scale = Math.min(Math.max(next.scale, CLOSEST), 1.2 * Math.max(x1 - x0, z1 - z0) / Math.min(size.value.w, size.value.h));
  view.value = onMap(map, next.x, next.z) ? { ...next, scale } : { ...view.value, scale };
  picture?.show(view.value);
}
const onPage = (x: number, z: number) => ({
  left: `${size.value.w / 2 + (x - view.value.x) / view.value.scale}px`, top: `${size.value.h / 2 - (z - view.value.z) / view.value.scale}px`,
});
/** A page's point in the map's metres. */
function onGround(px: number, py: number): [number, number] {
  const box = canvas.value!.getBoundingClientRect(), { x, z, scale } = view.value;
  return [x + (px - box.left - box.width / 2) * scale, z - (py - box.top - box.height / 2) * scale];
}
function zoom(by: number, px?: number, py?: number) {
  const { x, z, scale } = view.value, next = scale * by;
  if (px === undefined || py === undefined) return show({ x, z, scale: next });
  const [gx, gz] = onGround(px, py);
  show({ x: gx + (x - gx) * by, z: gz + (z - gz) * by, scale: next });
}
async function pick(choice: StartChoice | undefined, look = true) {
  looking = undefined;
  wet.value = false;
  start.value = choice;
  if (!look) return;
  await nextTick();
  if (at.value) show({ x: at.value.x, z: at.value.z, scale: Math.min(view.value.scale, NEAR) });
}
/** While the last tap's place, shown as picked already, is looked at: is it water? Then it goes back to what was picked before. */
let looking: Promise<void> | undefined, before = start.value;
function pickAt(x: number, z: number) {
  const map = field.value;
  if (!map || !anywhere.value || !onMap(map, x, z)) return;
  if (!looking) before = start.value;
  wet.value = false;
  start.value = { map: props.map, at: [Math.round(x * 10) / 10, Math.round(z * 10) / 10], heading: at.value?.heading ?? 0 };
  const look = looking = picture!.isWater(x, z).then((water) => {
    if (look !== looking || gone) return;
    looking = undefined;
    if (!water) return;
    start.value = before;
    wet.value = true;
  });
  look.catch(reportAsyncError);
}
/** A place still being looked at is waited for, not longer than this, ms: the flight looks again, and says when it is water. */
const LONGEST_LOOK = 3000;
const waiting = ref(false);
async function finish() {
  if (waiting.value) return;
  if (looking) {
    waiting.value = true;
    await Promise.race([looking.catch(() => {}), new Promise((done) => setTimeout(done, LONGEST_LOOK))]);
    waiting.value = false;
    if (gone || wet.value) return;
  }
  emit('done');
}

const facing = computed({
  get: () => Math.round((((own.value?.heading ?? 0) * 180 / Math.PI) % 360 + 360) % 360),
  set: (degrees: number) => { if (own.value) start.value = { ...own.value, heading: degrees * Math.PI / 180 }; },
});

// Drag to move, pinch or wheel to zoom, tap to pick.
const down = new Map<number, { x: number; y: number }>(), TAP = 8;
let moved = 0;
function press(e: PointerEvent) {
  if (!down.size) moved = 0;
  else moved = Infinity; // two fingers are no tap
  down.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.value!.setPointerCapture(e.pointerId);
}
function drag(e: PointerEvent) {
  const was = down.get(e.pointerId);
  if (!was) return;
  const other = [...down].find(([id]) => id !== e.pointerId)?.[1], dx = e.clientX - was.x, dy = e.clientY - was.y;
  moved += Math.hypot(dx, dy);
  if (other) {
    const before = Math.hypot(was.x - other.x, was.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (before > 10 && now > 10) zoom(before / now, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
  }
  const part = view.value.scale / down.size;
  if (moved > TAP) show({ ...view.value, x: view.value.x - dx * part, z: view.value.z + dy * part });
  down.set(e.pointerId, { x: e.clientX, y: e.clientY });
}
function release(e: PointerEvent) {
  if (!down.delete(e.pointerId) || down.size || moved > TAP || e.type !== 'pointerup') return;
  const pin = pinAt(e.clientX, e.clientY);
  if (pin) pick({ map: props.map, id: pin.id }, false).catch(reportAsyncError);
  else pickAt(...onGround(e.clientX, e.clientY));
}
/** How far from its middle a pin is picked, px: as drawn where a tap may also mean the ground beside it, else a finger's width. */
const PIN = 12, RUNWAY_PIN = 17, FINGER = 24;
/** The pin under a tap. Not buttons: on a touch screen the browser gives those the taps beside them too. */
function pinAt(px: number, py: number) {
  const [x, z] = onGround(px, py), { scale } = view.value;
  let found: (typeof points.value)[number] | undefined, least = Infinity;
  for (const p of points.value) {
    const far = Math.hypot(p.x - x, p.z - z) / scale;
    if (far < least && far <= (anywhere.value ? p.runway ? RUNWAY_PIN : PIN : FINGER)) { found = p; least = far; }
  }
  return found;
}

onMounted(() => {
  resized = new ResizeObserver(() => {
    const el = canvas.value;
    if (!el) return;
    size.value = { w: el.clientWidth || 1, h: el.clientHeight || 1 };
    picture?.redraw();
  });
  resized.observe(canvas.value!);
  resolveMap(props.map, props.places).then((map) => {
    if (gone) return;
    field.value = map;
    size.value = { w: canvas.value!.clientWidth || 1, h: canvas.value!.clientHeight || 1 };
    picture = createStartMap(canvas.value!, map, tilesOf(props.places.find((p) => p.slug === map.id)));
    const a = at.value!;
    show({ x: a.x, z: a.z, scale: 2400 / Math.min(size.value.w, size.value.h) });
  }).catch((e: unknown) => { failed.value = true; reportAsyncError(e); });
});
onBeforeUnmount(() => {
  gone = true;
  resized?.disconnect();
  picture?.dispose();
});
</script>

<template>
  <div class="starts wide">
    <section class="map" :aria-label="t.starts.map">
      <canvas
        ref="canvas" :class="{ anywhere }" @pointerdown="press" @pointermove="drag" @pointerup="release" @pointercancel="release"
        @wheel.prevent="zoom($event.deltaY > 0 ? 1.25 : 0.8, $event.clientX, $event.clientY)"
      />
      <span
        v-for="p in points" :key="p.id" class="pin" aria-hidden="true" :class="{ on: start && 'id' in start && start.id === p.id }" :style="onPage(p.x, p.z)"
      >{{ p.runway ?? '' }}</span>
      <svg v-if="at" class="here" :style="onPage(at.x, at.z)" viewBox="-20 -20 40 40" aria-hidden="true">
        <path :transform="`rotate(${at.heading * 180 / Math.PI})`" d="M0 -17L10 11L0 5L-10 11Z" />
      </svg>
      <div class="zoom">
        <button :aria-label="t.starts.closer" :title="t.starts.closer" @click="zoom(0.6)">+</button>
        <button :aria-label="t.starts.farther" :title="t.starts.farther" @click="zoom(1.6)">−</button>
      </div>
      <p v-if="wet || failed || !field" class="say" role="status">{{ failed ? t.starts.failed : wet ? t.starts.water : t.starts.loading }}</p>
      <p v-if="field?.imageryCredit" class="credit">{{ field.imageryCredit }}</p>
    </section>
    <section class="list" :aria-label="t.starts.title">
      <p class="tip">{{ anywhere ? t.starts.anywhereTip : t.starts.placesTip }}</p>
      <div class="names" role="group" :aria-label="t.starts.title">
        <button :aria-pressed="!start" @click="pick(undefined)">{{ t.starts.usual }}</button>
        <button v-if="own" aria-pressed="true" @click="pick(own)">{{ t.starts.own }}</button>
        <button v-for="p in points" :key="p.id" :aria-pressed="!!start && 'id' in start && start.id === p.id" @click="pick({ map, id: p.id })">
          {{ startName(p.id) }}
        </button>
      </div>
      <label v-if="own" class="facing">
        <span>{{ t.starts.facing(String(facing).padStart(3, '0')) }}</span>
        <input v-model.number="facing" type="range" min="0" max="355" step="5">
      </label>
      <button class="done" :aria-busy="waiting" @click="finish">{{ waiting ? t.starts.looking : t.starts.done }}</button>
    </section>
  </div>
</template>

<style scoped>
.starts { flex: 1; min-height: 0; display: flex; gap: 14px; padding: 14px 16px; }
.map { position: relative; flex: 1; min-width: 0; min-height: 0; border-radius: 14px; overflow: hidden; background: #22303d; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
canvas.anywhere { cursor: crosshair; }
button {
  font: inherit; color: inherit; cursor: pointer; min-height: 44px; border: 1px solid #2c3d4e; background: #17222e; border-radius: 10px;
}
.pin {
  position: absolute; translate: -50% -50%; min-width: 34px; min-height: 34px; padding: 0 6px; border-radius: 99px;
  box-sizing: border-box; display: grid; place-items: center; pointer-events: none;
  border: 2px solid #fff; background: rgb(13 20 28 / 80%); font-weight: 700; font-size: 14px;
}
.pin:empty { min-width: 24px; min-height: 24px; padding: 0; background: #6fd0ff; }
.pin.on { border-color: #ff8a3d; }
.here { position: absolute; translate: -50% -50%; width: 44px; height: 44px; pointer-events: none; }
.here path { fill: #ff8a3d; stroke: #1a0d02; stroke-width: 1.5; stroke-linejoin: round; }
.zoom { position: absolute; right: 10px; bottom: 10px; display: grid; gap: 6px; }
.zoom button { width: 44px; font-size: 22px; font-weight: 700; }
.say {
  position: absolute; left: 50%; top: 12px; translate: -50%; margin: 0; padding: 8px 14px; border-radius: 10px; width: max-content; max-width: 80%;
  background: rgb(13 20 28 / 90%); font-weight: 600; font-size: 14px;
}
.credit { position: absolute; left: 0; bottom: 0; right: 64px; margin: 0; padding: 2px 8px; font-size: 10px; color: #fff; text-shadow: 0 0 3px #000; pointer-events: none; }
.list { width: 260px; flex: none; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.tip { margin: 0; font-size: 14px; color: #a9bac9; }
.names { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
.names button { flex: none; padding: 0 12px; text-align: left; font-weight: 600; }
.names [aria-pressed='true'] { border-color: #ff8a3d; background: #2a2119; }
.facing { display: grid; gap: 4px; font-size: 14px; }
.facing input { width: 100%; height: 32px; accent-color: #ff8a3d; }
.done[aria-busy='true'] { cursor: progress; }
.done { flex: none; background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; font-weight: 700; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
@container (orientation: portrait) {
  .starts { flex-direction: column; }
  .list { width: auto; max-height: 45%; }
}
@container (orientation: landscape) and (max-height: 500px) {
  .starts { padding: 8px 12px; }
  .list { width: 220px; gap: 6px; }
  .tip { font-size: 12px; }
}
</style>
