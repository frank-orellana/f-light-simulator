<script setup lang="ts">
// Switches and levers (AUX_CONTROLS): shows each one's live value and lets the player
// assign it to a channel by moving it, invert it or clear it.
import { computed, ref } from 'vue';
import {
  AUX_CONTROLS, AUX_NAMES, CONTROL_NAMES, readControls,
  type AuxName, type Binding, type Mapping, type SwitchSteps,
} from '@f-light/core/input';
import { assistFromSwitch } from '@f-light/core/assist';
import { t } from '../i18n';
import { inputLabel } from './inputLabel';
import { raw } from './live';
import { steppable, useAuxAssign } from './useAuxAssign';

const props = defineProps<{ mapping: Mapping; axes: number }>();
/** A new binding for a control, or undefined to clear it. */
const emit = defineEmits<{ bind: [name: AuxName, binding: Binding | undefined] }>();

// Its own stepping state, so a button that steps a switch shows it stepping here too.
const steps: SwitchSteps = {};
const values = computed(() => readControls(raw.value, props.mapping, steps).aux ?? {});

/** The value as the player thinks of it: "2 of 3" for a switch, a percentage for a lever. */
function shown(name: AuxName) {
  const v = values.value[name];
  if (v === undefined) return t.notAssigned;
  const spec = AUX_CONTROLS[name];
  if (name === 'flightMode') return t.assists[assistFromSwitch(v, 'trainer')].name;
  return spec.kind === 'switch' ? t.switchPosition(v + 1, spec.positions) : t.graphics.percent(Math.round(v * 100));
}

/**
 * Extra buttons being asked for after the switch's first: the one that steps down, or one per
 * position (got: those found so far). null: assigning the switch itself, as usual.
 */
const extra = ref<{ kind: 'down' } | { kind: 'each'; got: number[]; total: number } | null>(null);

// Assigning by moving it, skipping channels other controls already use (and, for extra
// buttons, the switch's own).
const used = (name: AuxName) => [
  ...CONTROL_NAMES.flatMap((n) => props.mapping[n]?.channel ?? []),
  ...AUX_NAMES.filter((n) => n !== name).flatMap((n) => props.mapping[n]?.channel ?? []),
  ...(extra.value?.kind === 'down' ? [props.mapping[name]?.channel ?? -1] : []),
  ...(extra.value?.kind === 'each' ? extra.value.got : []),
];
const { assigning, candidate, countdown, start, done, cancel: stop } = useAuxAssign(raw, used, found);
function cancel() { extra.value = null; stop(); }

/** A switch's binding without the ways it is used, to set one of them. */
function plain(b: Binding): Binding {
  const { step: _s, opposite: _o, each: _e, positions: _p, ...rest } = b;
  return rest;
}
const button = (b: Binding): Binding => ({ channel: b.channel, rest: b.rest, min: b.min, max: b.max, sign: b.sign });

function found(name: AuxName, b: Binding) {
  const x = extra.value;
  const now = props.mapping[name];
  if (!x || !now) { emit('bind', name, b); return; }
  if (x.kind === 'down') {
    extra.value = null;
    emit('bind', name, { ...plain(now), step: true, opposite: button(b) });
    return;
  }
  x.got.push(b.channel);
  if (x.got.length < x.total) { start(name); return; }
  extra.value = null;
  emit('bind', name, { ...plain(now), channel: x.got[0], rest: 0, min: 0, max: 1, sign: 1, each: [...x.got] });
}

type How = 'hold' | 'round' | 'updown' | 'each';
const HOWS: How[] = ['hold', 'round', 'updown', 'each'];
function howOf(b: Binding): How {
  if (b.each) return 'each';
  if (!b.step) return 'hold';
  return b.opposite ? 'updown' : 'round';
}
/** Buttons (or a switch already on buttons): they can step or have one per position. */
const onButtons = (b: Binding) => !!b.each || (b.min === 0 && b.max === 1);
function setHow(name: AuxName, e: Event) {
  const b = props.mapping[name];
  if (!b) return;
  const how = (e.target as HTMLSelectElement).value as How;
  if (how === 'hold') emit('bind', name, plain(b));
  else if (how === 'round') emit('bind', name, { ...plain(b), step: true });
  else {
    const spec = AUX_CONTROLS[name];
    extra.value = how === 'updown' ? { kind: 'down' } : { kind: 'each', got: [], total: spec.kind === 'switch' ? spec.positions : 2 };
    start(name);
  }
}
/** A position in words: the flight mode's level, else "2 of 3". */
function positionName(name: AuxName, i: number, of: number) {
  return name === 'flightMode' ? t.assists[assistFromSwitch(i, 'trainer')].name : t.switchPosition(i + 1, of);
}
const prompt = computed(() => {
  const name = assigning.value;
  if (!name) return '';
  const x = extra.value;
  if (x?.kind === 'down') return t.assignDown(t.auxControls[name]);
  if (x?.kind === 'each') return t.assignEach(t.auxControls[name], positionName(name, x.got.length, x.total));
  return t.assignHelp(t.auxControls[name]);
});

// Flight mode on a 2-position switch: which two levels its positions pick.
const LEVELS = ['', '0,1', '1,2', '0,2'];
const levelName = (key: string) => (key
  ? key.split(',').map((p) => t.assists[assistFromSwitch(Number(p), 'trainer')].name).join(' / ')
  : t.switchLevelsAll);
function setLevels(e: Event) {
  const b = props.mapping.flightMode;
  if (!b) return;
  const key = (e.target as HTMLSelectElement).value;
  const { positions: _, ...rest } = b;
  emit('bind', 'flightMode', key ? { ...rest, positions: key.split(',').map(Number) } : rest);
}
/** A flight mode button's presses also stop at Easy. */
function toggleEasy() {
  const b = props.mapping.flightMode;
  if (!b) return;
  const { easy: _, ...rest } = b;
  emit('bind', 'flightMode', b.easy ? rest : { ...b, easy: true });
}
function invert(name: AuxName) {
  const b = props.mapping[name];
  if (b) emit('bind', name, { ...b, sign: b.sign === 1 ? -1 : 1 });
}
</script>

<template>
  <h3>{{ t.auxTitle }}</h3>
  <p class="note">{{ t.auxNote }}</p>

  <div v-if="assigning" class="assigning">
    <p>{{ prompt }}</p>
    <p class="detected">{{ candidate ? t.guided.got(inputLabel(candidate, axes)) : t.waiting }}</p>
    <p v-if="candidate" class="note">{{ t.autoNext(countdown) }}</p>
    <button class="primary" :disabled="!candidate" @click="done">{{ t.assignDone }}</button>
    <button @click="cancel">{{ t.cancel }}</button>
  </div>

  <template v-else>
    <div v-for="name in AUX_NAMES" :key="name" class="row">
      <span>{{ t.auxControls[name] }}</span>
      <span class="value" :class="{ none: !mapping[name] }">{{ shown(name) }}</span>
      <span class="channel">{{ mapping[name] ? inputLabel(mapping[name]!, axes) : '' }}</span>
      <span class="buttons">
        <button @click="start(name)">{{ t.assign }}</button>
        <template v-if="mapping[name]">
          <select
            v-if="steppable(name) && onButtons(mapping[name]!)" class="step" :aria-label="t.switchHow" :title="t.switchHowNote"
            :value="howOf(mapping[name]!)" @change="setHow(name, $event)"
          >
            <option v-for="h in HOWS" :key="h" :value="h">{{ t.switchHows[h] }}</option>
          </select>
          <select
            v-if="name === 'flightMode' && !mapping[name]!.step && !mapping[name]!.each" class="step"
            :aria-label="t.switchLevels" :title="t.switchLevelsNote"
            :value="mapping[name]!.positions?.join(',') ?? ''" @change="setLevels"
          >
            <option v-for="k in LEVELS" :key="k" :value="k">{{ levelName(k) }}</option>
          </select>
          <label v-if="name === 'flightMode' && mapping[name]!.step" class="step" :title="t.stepEasyNote">
            <input type="checkbox" :checked="!!mapping[name]!.easy" @change="toggleEasy"> {{ t.stepEasy }}
          </label>
          <button @click="invert(name)">{{ t.invert }}</button>
          <button @click="emit('bind', name, undefined)">{{ t.clear }}</button>
        </template>
      </span>
    </div>
  </template>
</template>

<style scoped>
h3 { margin: 14px 0 2px; font-size: 14px; }
.note { margin: 0 0 6px; color: #aab; font-size: 12px; }
.row { display: grid; grid-template-columns: 1fr 64px minmax(0, 1fr) auto; gap: 8px; align-items: center; margin: 4px 0; }
.value { font-variant-numeric: tabular-nums; }
.none, .channel { color: #aab; font-size: 12px; }
.buttons { display: flex; gap: 4px; justify-content: end; align-items: center; }
.step { font-size: 12px; color: #ccd; white-space: nowrap; }
.assigning { padding: 8px 10px; border-radius: 8px; background: #ffffff0d; }
.assigning p { margin: 0 0 6px; }
.assigning button { margin-right: 6px; }
.detected { color: #9e9; font-style: italic; }
button { min-height: 28px; }
.primary { font-weight: bold; }
</style>
