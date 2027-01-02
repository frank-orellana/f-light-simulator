<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, type Component } from 'vue';
import {
  OSD_SCALE, PLACED_OSD_ITEMS, osdItemFor, osdLayoutOf, osdOpacity, osdScale,
  type Orientation, type OsdItem, type OsdPlacement, type OsdSettings, type PlacedOsdItem,
} from '@f-light/core/settings';
import { AIRCRAFT_CATEGORIES, findAircraft, viewsOf, type AircraftCategory } from '@f-light/core/aircraft';
import { t } from '../../i18n';
import Dropdown from '../Dropdown.vue';
import { status } from '../live';
import Live from '../Live.vue';
import { cardBottom } from '../cardSpace';
import { endWindow, startWindow } from '../windows';
import { COMPACT_FLAPS, DRONE_OSD, RACE_LIFT, SHORT_FLAPS, dataAboveStick, lowRace, placementAt, placementOf, placementStyle, shortData, useCanRotate, useCompact, useLow, useOrientation, useShort } from './layout';
import { defaultRadio, savedRadio, usualWidth } from './radioPlace';
import OsdRace from './OsdRace.vue';
import type { RaceSnapshot } from '@f-light/core/race/runner';
import type { StickMode } from '@f-light/core/input';
import OsdAttitude from './OsdAttitude.vue';
import FlapsLever from './FlapsLever.vue';
import OsdControls from './OsdControls.vue';
import OsdDrone from './OsdDrone.vue';
import OsdFlightData from './OsdFlightData.vue';
import OsdHomeArrow from './OsdHomeArrow.vue';
import OsdPerformance from './OsdPerformance.vue';
import OsdRadioScreen from './OsdRadioScreen.vue';
import type { View } from '../../render/scene';
import type { CrashRule } from '@f-light/core/race/track';

/**
 * editing: elements can be dragged; each drop emits move for the current window shape.
 * view: the camera view, for elements shown only in some views.
 */
/** lesson: the lesson's own display replaces the flight data and the attitude indicator. */
/**
 * leaving: the editor asks whether to leave without saving (App: Exit or Esc with changes).
 * scale: an element's size, set in the editor; exit: leave without saving (asked first when
 * something changed); keep: keep editing after all.
 */
/** aircraft: the aircraft (its id) drawn for; its kind's layout is drawn and edited (each kind has its own). */
const props = defineProps<{
  osd: OsdSettings; aircraft: string; editing: boolean; view: View; hideCrash?: boolean; raceCrash?: CrashRule; lesson?: boolean;
  leaving?: boolean;
  /** Reads the race being flown, new every frame, so only inside <Live> (its info is shown only
   *  then), and the stored personal best lap. */
  race?: () => RaceSnapshot | null; racePb?: number;
  /** The pilot's transmitter mode, for the radio screen's gimbals. */
  stickMode?: StickMode;
  /** Buttons for the flaps: the player flies with the screen's sticks. */
  flapsLever?: boolean;
  /** What flips a drone over (turtle mode), by its name: a key, a controller's button. */
  turtleInputs?: string[];
  /** How far from the right edge the help button and the controller's reach along the top, px. */
  cornerTaken?: number;
}>();
const emit = defineEmits<{
  /** Without a placement: back to its default. */
  move: [orientation: Orientation, item: PlacedOsdItem, placement: OsdPlacement | undefined];
  scale: [item: PlacedOsdItem, scale: number];
  /** In the editor: lay out another kind of aircraft. */
  category: [category: AircraftCategory];
  reset: [orientation: Orientation];
  done: [];
  exit: [];
  discard: [];
  keep: [];
  flaps: [step: 1 | -1];
  /** Flip the drone back over. */
  turtle: [];
}>();

const ELEMENTS: Record<PlacedOsdItem, Component> = {
  flightData: OsdFlightData, attitude: OsdAttitude, performance: OsdPerformance, radioScreen: OsdRadioScreen, race: OsdRace,
  controls: OsdControls, droneOsd: OsdDrone,
};
const spec = computed(() => findAircraft(props.aircraft));
const category = computed(() => spec.value?.category ?? 'airplane');
/** The race info in the layout editor when no race is flown, to place it. */
const SAMPLE_RACE: RaceSnapshot = {
  phase: 'racing', countdown: 0, holdControls: false, time: 42.3, lap: 2, laps: 3, gate: 4, gates: 9,
  nextGate: null, afterGate: null, nextStep: -1, afterStep: -1, missed: false, lapTime: 12.1, lapClock: 12.1,
  lastLap: 30.2, bestLap: 30.2, delta: null, penalties: 0, position: 1, pilots: 1,
};
const extra = (item: PlacedOsdItem) => (item === 'race' ? { snapshot: props.race?.() ?? SAMPLE_RACE, pb: props.racePb }
  : item === 'controls' ? { yoke: !!spec.value?.flight?.look.cockpit.cabin }
  : item === 'droneOsd' ? { scale: scaleOf(item), aircraft: props.aircraft, units: props.osd.units }
  : item === 'flightData' ? { lever: props.flapsLever && !props.editing && !compact.value, noFlaps: props.flapsLever && !props.editing, onFlaps: (step: 1 | -1) => emit('flaps', step) }
  : item === 'radioScreen' ? { aircraft: props.aircraft, units: props.osd.units, stickMode: props.stickMode, ...asControl(item), place: radioPlace(), onPlace: (to?: OsdPlacement) => emit('move', orientation.value, item, to) } : {});
/** Elements that belong to some views only; shown in every view while editing, to place them. */
// In the ground view the pilot stands at the start: no arrow needed.
const ONLY_IN: Partial<Record<OsdItem, View[]>> = { radioScreen: ['ground'], homeArrow: ['cockpit', 'onboard', 'chase'] };
/** The OSD is in the video: an RC airplane's in its onboard view, a helicopter's in its FPV, a drone's in every view but the ground, where the radio's screen has it. */
const inVideo = () => props.view === 'onboard' || (props.editing && !!spec.value && viewsOf(spec.value).includes('onboard'))
  || (!!spec.value?.flight?.look.cockpit.fpv && (props.editing || props.view === 'cockpit'
  || (category.value === 'drone' && (props.view === 'chase' || !on('radioScreen')))));
const IN_LESSONS_HIDDEN: OsdItem[] = ['flightData', 'attitude'];
const on = (item: OsdItem) => props.osd.show[item];
const shown = (item: OsdItem) => on(item) && osdItemFor(item, category.value) && (item !== 'droneOsd' || inVideo()) && (props.editing
  || ((ONLY_IN[item]?.includes(props.view) ?? true) && !(props.lesson && IN_LESSONS_HIDDEN.includes(item))
    && (item !== 'race' || !!props.race)));

const orientation = useOrientation();
const canRotate = useCanRotate(orientation);
const compact = useCompact(), short = useShort(), low = useLow();
const flapsStyle = computed(() => (compact.value ? { ...itemStyle('flightData'), bottom: 'auto', ...placementStyle(short.value ? SHORT_FLAPS : COMPACT_FLAPS[orientation.value]) } : itemStyle('flightData')));

/** Anything that can be dragged: an element, or the editor's own toolbar. */
type Target = PlacedOsdItem | 'toolbar';

/** The element last pressed in the editor: the toolbar sets its size. */
const selected = ref<PlacedOsdItem>();
function setScale(e: Event) {
  const scale = valueOf(e);
  if (selected.value === 'radioScreen') emit('move', orientation.value, 'radioScreen', { ...(radioPlace() ?? defaultRadioPlace()), scale });
  else if (selected.value) emit('scale', selected.value, scale);
}
const scaleOf = (item: PlacedOsdItem) => (item === 'radioScreen' ? radioPlace()?.scale ?? 1 : osdScale(props.osd, category.value, item));
/** The radio places itself, in flight too (OsdRadioScreen.vue); its size is kept with its place. */
const radioPlace = () => osdLayoutOf(props.osd, category.value).places[orientation.value].radioScreen;
function defaultRadioPlace() {
  const box = area.value!.getBoundingClientRect();
  return savedRadio(defaultRadio(box, innerWidth, innerHeight), box, usualWidth(innerWidth, innerHeight));
}

/** By keyboard or controller there is no dragging: pressed, an element is picked, and the toolbar gets a slider for each way. */
const byKeys = ref(false);
function pickByKeys(item: PlacedOsdItem, e: MouseEvent | KeyboardEvent) {
  if (!props.editing || (e instanceof MouseEvent && e.detail)) return; // a finger's or a mouse's click: pick did it
  selected.value = item;
  byKeys.value = true;
}
/** Where the picked one is, for those sliders. */
const pickedAt = () => (selected.value === 'radioScreen' ? radioPlace() ?? defaultRadioPlace() : placement(selected.value!));
function slide(way: 'x' | 'y', e: Event) {
  const at = { ...pickedAt(), [way]: valueOf(e) };
  emit('move', orientation.value, selected.value!, at);
}
const valueOf = (e: Event) => Number((e.target as HTMLInputElement).value) / 100;
/** What makes an element one of the editor's controls. */
const asControl = (item: PlacedOsdItem) => (props.editing ? { tabindex: 0, role: 'button', 'aria-label': t.osd.items[item], 'aria-pressed': selected.value === item } : {});

const area = ref<HTMLElement>();
// Editing, the whole layout is the window in front: Tab and the controller go through its elements and the toolbar.
watch(() => props.editing && area.value, (el, was) => {
  if (was) endWindow(was);
  if (el) startWindow(el);
  else selected.value = undefined;
}, { immediate: true, flush: 'post' });
onBeforeUnmount(() => { if (props.editing && area.value) endWindow(area.value); });
const dragged = ref<{ target: Target; placement: OsdPlacement }>();
// Where the player moved the toolbar out of the way; not saved with the layout.
const toolbarAt = ref<OsdPlacement>({ x: 0.5, y: 0.5 });
let grab: { el: HTMLElement; dx: number; dy: number; moved: boolean } | undefined;

/** CSS for an element: its placement, and the race info lifted above the sticks by default. */
function itemStyle(item: PlacedOsdItem) {
  const style = placementStyle(placement(item), scaleOf(item));
  const lifted = item === 'race' && orientation.value === 'landscape' && !osdLayoutOf(props.osd, category.value).places.landscape.race
    && dragged.value?.target !== 'race';
  const byStick = item === 'flightData' && orientation.value === 'landscape' && !osdLayoutOf(props.osd, category.value).places.landscape.flightData && dragged.value?.target !== item;
  // Those buttons lie over the top right corner: a frame rate box placed there stands left of them, so its position can be read.
  const at = placement(item), aside = item === 'performance' && props.cornerTaken && at.x > 0.9 && at.y < 0.1;
  return { ...style, ...(aside && { marginLeft: `-${props.cornerTaken}px` }), ...(lifted && (low.value ? lowRace(besideRace(), scaleOf(item)) : RACE_LIFT)), ...(byStick && (short.value ? shortData : dataAboveStick)(scaleOf(item))), ...(item === 'droneOsd' && underCard()), '--osd-bg': `rgba(0, 0, 0, ${osdOpacity(props.osd, item)})` };
}

/** What the right edge holds beside the race info on a low screen, px: the help button, or a phone's flaps' buttons; on a very low one the stick, which reaches up to it. */
const besideRace = () => (short.value ? (props.flapsLever ? 276 : 190) : props.flapsLever && compact.value ? 92 : 48);

/** On a phone on its side a lesson's or mission's card lies over the top of the drone OSD: it goes under the card, smaller where that is too low. */
function underCard() {
  if (!compact.value || orientation.value !== 'landscape' || !cardBottom.value || props.editing || !area.value) return undefined;
  const { offsetTop: top, clientHeight: room } = area.value, scale = scaleOf('droneOsd'), at = placement('droneOsd');
  const height = DRONE_OSD.landscape[1], from = cardBottom.value + 4 - top;
  if (at.y * (room - height) + at.y * height * (1 - scale) >= from) return undefined;
  const fits = Math.min(scale, (room - from) / height);
  return { ...placementStyle({ x: at.x, y: 0 }, fits), top: `${from}px` };
}

function placement(target: Target) {
  if (dragged.value?.target === target) return dragged.value.placement;
  return target === 'toolbar' ? toolbarAt.value : placementOf(props.osd, category.value, orientation.value, target);
}

function pick(target: Target, e: PointerEvent) {
  if (!props.editing || (e.target as HTMLElement).closest('button, input, label')) return;
  byKeys.value = false;
  if (target === 'radioScreen') { selected.value = target; return; }
  const el = e.currentTarget as HTMLElement;
  const r = el.getBoundingClientRect();
  grab = { el, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
  if (target !== 'toolbar') selected.value = target;
  el.setPointerCapture(e.pointerId);
  dragged.value = { target, placement: placement(target) };
}
function drag(e: PointerEvent) {
  if (!grab || !dragged.value) return;
  const box = area.value!.getBoundingClientRect();
  grab.moved = true;
  dragged.value = {
    target: dragged.value.target,
    placement: placementAt(e.clientX - grab.dx - box.left, e.clientY - grab.dy - box.top, grab.el.getBoundingClientRect(), box),
  };
}
function drop() {
  // A tap is not a move: only dragged elements leave the default layout.
  if (grab?.moved && dragged.value) {
    const { target, placement: p } = dragged.value;
    if (target === 'toolbar') toolbarAt.value = p;
    else emit('move', orientation.value, target, p);
  }
  grab = undefined;
  dragged.value = undefined;
}
</script>

<template>
  <div ref="area" class="osd" :class="{ editing }">
    <Live><OsdHomeArrow v-if="(race ? !!race()?.nextGate : shown('homeArrow')) && !editing" :race="!!race" :missed="race?.()?.missed" /></Live>
    <template v-for="item in PLACED_OSD_ITEMS" :key="item">
      <div
        v-if="shown(item)" class="item" :class="[item, { selected: editing && selected === item }]"
        v-bind="item === 'radioScreen' ? {} : asControl(item)"
        :style="item === 'radioScreen' ? undefined : itemStyle(item)" :data-covers="item === 'droneOsd' || item === 'radioScreen' ? undefined : ''"
        @pointerdown="pick(item, $event)" @pointermove="drag" @pointerup="drop" @pointercancel="drop"
        @click="pickByKeys(item, $event)" @keydown.enter="pickByKeys(item, $event)"
      >
        <Live><component :is="ELEMENTS[item]" :osd="osd" v-bind="extra(item)" /></Live>
      </div>
    </template>
    <!-- No room in the flight data (a phone), or it is hidden (a lesson, the player's choice): the flaps' buttons on their own. -->
    <div v-if="flapsLever && !editing && (compact || !shown('flightData'))" class="item flightData" :style="flapsStyle" data-covers>
      <FlapsLever @step="emit('flaps', $event)" />
    </div>
    <div v-if="status.crashed && !editing && !hideCrash" class="crash" role="alert">
      {{ raceCrash ? t.crashedRace[raceCrash](status.resetIn, status.inWater) : t.crashed(status.resetIn, status.inWater) }}
    </div>
    <div v-else-if="status.turtle === 'flipping' && !editing" class="crash turtle" role="status">{{ t.turtleMode }}</div>
    <div v-else-if="status.turtle === 'waiting' && !editing" class="crash upside-down" role="alert">
      {{ t.upsideDown(turtleInputs ?? []) }}
      <button type="button" @click="emit('turtle')">{{ t.flipOver }}</button>
    </div>
    <div v-else-if="status.returnIn && !editing" class="crash outside" role="alert">{{ t.returnToField(status.returnIn) }}</div>
    <div v-if="status.stall && !editing" class="stall" :class="{ 'under-card': cardBottom }" role="alert">{{ t.stall }}</div>
    <div v-else-if="status.rotorWarning && !editing" class="stall" :class="{ 'under-card': cardBottom }" role="alert">{{ t.rotorWarnings[status.rotorWarning] }}</div>

    <div
      v-if="editing" class="toolbar" :style="placementStyle(placement('toolbar'))"
      @pointerdown="pick('toolbar', $event)" @pointermove="drag" @pointerup="drop" @pointercancel="drop"
    >
      <template v-if="leaving">
        <p>{{ t.osd.leaveLayout }}</p>
        <div>
          <button @click="emit('discard')">{{ t.osd.leaveWithoutSaving }}</button>
          <button class="done" @click="emit('keep')">{{ t.osd.keepEditing }}</button>
        </div>
      </template>
      <template v-else>
        <p>{{ t.osd.layoutHint }}</p>
        <label class="for">
          <span>{{ t.osd.layoutFor }}</span>
          <Dropdown
            :value="category" :options="AIRCRAFT_CATEGORIES.map((c) => ({ value: c, text: t.osd.layoutCategories[c] }))"
            @change="emit('category', $event)"
          />
        </label>
        <p v-if="canRotate" class="orientation">{{ t.osd.editingLayout[orientation] }}</p>
        <label v-if="selected" class="size">
          <span>{{ t.osd.sizeOf(t.osd.items[selected]) }}</span>
          <input
            type="range" :min="OSD_SCALE.min * 100" :max="OSD_SCALE.max * 100" step="10"
            :value="Math.round(scaleOf(selected) * 100)" @input="setScale"
          >
          <output>{{ t.graphics.percent(Math.round(scaleOf(selected) * 100)) }}</output>
        </label>
        <template v-if="selected && byKeys">
          <label v-for="way in (['x', 'y'] as const)" :key="way" class="size">
            <span>{{ way === 'x' ? t.osd.across : t.osd.down }}</span>
            <input type="range" min="0" max="100" step="5" :value="Math.round(pickedAt()[way] * 100)" @input="slide(way, $event)">
          </label>
        </template>
        <div>
          <slot name="actions" />
          <button @click="emit('reset', orientation)">{{ t.osd.resetLayout }}</button>
          <button @click="emit('exit')">{{ t.osd.exit }}</button>
          <button class="done" @click="emit('done')">{{ t.osd.done }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped src="../fingers.css"></style>
<style scoped>
.osd {
  position: fixed; pointer-events: none; z-index: 1;
  top: max(8px, env(safe-area-inset-top)); bottom: max(8px, env(safe-area-inset-bottom));
  left: max(8px, env(safe-area-inset-left)); right: max(8px, env(safe-area-inset-right));
  color: #fff; font: 13px/1.4 system-ui, sans-serif;
  text-shadow: 0 1px 2px #000; /* readable with a clear background */
}
/* Portrait: the sticks take the whole bottom of the screen, so the elements stay above them;
   and a mission's or lesson's card is as wide as the screen, so they start below it (cardSpace.ts). */
@media (orientation: portrait) {
  .osd {
    top: max(8px, env(safe-area-inset-top), calc(var(--card-bottom, 0px) + 8px));
    bottom: max(8px, env(safe-area-inset-bottom), calc(var(--sticks-space, 0px) + 8px));
  }
}
.osd.editing { z-index: 6; }
/* The drone OSD is drawn over the view, as in goggles. */
.item.droneOsd { padding: 0; background: none; }
/* The radio places itself. */
.item.radioScreen { display: contents; }
/* max-content: near the right edge an absolutely placed box would otherwise wrap its text. */
.item { position: absolute; width: max-content; padding: 6px 8px; border-radius: 8px; background: var(--osd-bg); }
.editing .item { pointer-events: auto; touch-action: none; cursor: grab; user-select: none; }
.editing .item, .editing .radioScreen :deep(.radio) { outline: 2px dashed #6cf; outline-offset: 2px; }
.editing .item:active { cursor: grabbing; }
.editing .item.selected, .editing .selected :deep(.radio) { outline-style: solid; }
.crash {
  position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%);
  padding: 8px 14px; border-radius: 8px; background: #000a; color: #ff8080;
  font-weight: 700; font-size: 16px;
}
.crash.outside { color: #ffb347; }
.crash.turtle { color: #7fe08a; }
.crash.upside-down { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 14px; width: max-content; max-width: 90%; box-sizing: border-box; color: #ffd23f; }
.upside-down button {
  pointer-events: auto; touch-action: manipulation; cursor: pointer; min-height: 40px; padding: 0 16px;
  font: inherit; color: #fff; background: #2a8cff; border: 0; border-radius: 8px;
}
/* Above the crash message's place, blinking like a warning light. */
.stall {
  position: absolute; left: 50%; top: 28%; transform: translate(-50%, -50%);
  padding: 6px 16px; border-radius: 8px; background: #b00020d9; color: #fff;
  font-weight: 800; font-size: 18px; letter-spacing: 0.12em;
  animation: stall-blink 0.5s steps(1) infinite alternate;
}
/* Below a lesson's card and the live cue under it (TrainingHud.vue); upright, all of the osd starts below the card. */
@media (orientation: landscape) { .stall.under-card { top: calc(max(26%, var(--card-bottom, 0px) + 8px) + 62px); } }
@keyframes stall-blink { to { opacity: 0.35; } }
.toolbar {
  position: absolute; pointer-events: auto; touch-action: none; cursor: grab; user-select: none;
  /* A fixed width: shrink-to-fit would resize it, and move its anchor, while dragging. */
  width: min(320px, 90%); box-sizing: border-box; text-align: center; padding: 12px 16px; border-radius: 12px;
  background: #141a22e6; box-shadow: 0 8px 30px #0009;
}
.toolbar p { margin: 0 0 8px; }
.orientation { color: #9ab; font-size: 12px; }
.for { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; margin: 0; font-size: 12px; }
.for select { font: inherit; color: inherit; min-height: 32px; border-radius: 8px; border: 1px solid #fff3; background: #141a22; padding: 0 8px; }
.size { display: flex; align-items: center; gap: 8px; min-height: 44px; margin: 0; font-size: 12px; }
.size span { flex: none; }
.size input { flex: 1; min-width: 0; }
.size output { flex: none; min-width: 3.5em; text-align: right; font-variant-numeric: tabular-nums; }
.toolbar div { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
/* :slotted styles the buttons the caller puts in the actions slot the same way. */
.toolbar button, .toolbar :slotted(button) {
  font: inherit; color: inherit; cursor: pointer; min-height: 36px; padding: 0 14px;
  border-radius: 8px; border: 1px solid #fff3; background: #ffffff14;
}
.toolbar :slotted(button) { position: relative; }
.toolbar :slotted(button)::after { content: ''; position: absolute; inset: calc((100% - 44px) / 2) 0; } /* as in fingers.css */
.toolbar .done { border: 0; background: #2a8cff; font-weight: 600; }
</style>
