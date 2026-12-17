<script setup lang="ts">
// Switches and levers (AUX_CONTROLS) in controller setup, in groups by aircraft (core
// auxGroups.ts): each one's live value
// and input, Assign by moving it when not set, and behind Edit: how a button is used, the
// flight mode's levels, Reassign, Invert and Clear. ? explains the control.
import { computed, ref } from 'vue';
import { AUX_GROUP_NAMES, AUX_GROUPS, inputsTaken } from '@f-light/core/auxGroups';
import {
  auxSteps, invertBinding, isCentredAux, isNudgeAux, readControls,
  type AuxName, type Binding, type Mapping, type SwitchSteps,
} from '@f-light/core/input';
import { assistFromSwitch } from '@f-light/core/assist';
import { t } from '../i18n';
import { askWave } from './askWave';
import { assignPrompt, auxValue } from './auxValue';
import AuxDemo from './AuxDemo.vue';
import { inputLabel } from './inputLabel';
import { raw } from './live';
import { steppable, useAuxAssign } from './useAuxAssign';
import { useMovedInputs } from './movedInputs';
import ControlHelp from './ControlHelp.vue';
import type { ControllerType } from '@f-light/core/profile';

const props = defineProps<{ mapping: Mapping; axes: number; type: ControllerType }>();
/** A new binding for a control, or undefined to clear it. */
const emit = defineEmits<{ bind: [name: AuxName, binding: Binding | undefined] }>();

// Its own stepping state, so a button that steps a switch shows it stepping here too.
const steps: SwitchSteps = {};
const values = computed(() => readControls(raw.value, props.mapping, steps).aux ?? {});

/** Controls whose input is being pressed or moved: their row lights up for a moment. */
const moved = useMovedInputs(() => props.mapping).controls;

const shown = (name: AuxName) => auxValue(name, values.value[name]);

/**
 * Extra buttons being asked for after the switch's first: the one that steps down, or one per
 * position (got: those found so far). null: assigning the switch itself, as usual.
 */
const extra = ref<{ kind: 'down' | 'otherWay' } | { kind: 'each'; got: number[]; total: number; none?: number } | null>(null);

// Assigning by moving it, skipping channels the sticks use and those of other switches of the
// same aircraft or of every aircraft (and, for extra buttons, the switch's own): a switch may
// drive controls of different aircraft, such as flaps on airplanes and turtle on drones.
function used(name: AuxName) {
  const { channels, hats } = inputsTaken(name, props.mapping);
  // (A hat's other way is on its own channel.)
  if ((extra.value?.kind === 'down' || extra.value?.kind === 'otherWay') && !props.mapping[name]?.hat) channels.push(props.mapping[name]?.channel ?? -1);
  if (extra.value?.kind === 'each') channels.push(...extra.value.got);
  return { channels, hats };
}
const { assigning, candidate, half, countdown, start, done, cancel: stop } = useAuxAssign(raw, used, () => props.axes, found);
function cancel() { extra.value = null; stop(); }

/** The picture of the one being assigned: what was found, live; until then, one that works both
 *  ways goes the way asked. */
const asked = computed(() => {
  const name = assigning.value;
  const now = raw.value; // read every frame: also the clock for the wave
  if (!name) return 0;
  const b = candidate.value;
  if (b) {
    const v = readControls(now, { [name]: b }).aux?.[name] ?? 0;
    return half.value || extra.value?.kind === 'otherWay' ? -v : v;
  }
  if (!isCentredAux(name)) return 0;
  return half.value || extra.value?.kind === 'otherWay' ? -askWave() : askWave();
});

const GROUPS = AUX_GROUP_NAMES.map((key) => ({ key, names: AUX_GROUPS[key] as readonly AuxName[] }));
const open = ref<AuxName | null>(null);
const help = ref<AuxName | null>(null);
function assign(name: AuxName) {
  help.value = null;
  open.value = null;
  extra.value = null;
  start(name);
}
function clear(name: AuxName) {
  open.value = null;
  emit('bind', name, undefined);
}

/** A switch's binding without the ways it is used, to set one of them. */
function plain(b: Binding): Binding {
  const { step: _s, opposite: _o, each: _e, none: _n, positions: _p, ...rest } = b;
  return rest;
}
const button = (b: Binding): Binding => ({ channel: b.channel, rest: b.rest, min: b.min, max: b.max, sign: b.sign, ...(b.hat ? { hat: b.hat } : {}) });

function found(name: AuxName, b: Binding) {
  const x = extra.value;
  const now = props.mapping[name];
  if (!x || !now) { emit('bind', name, b); return; }
  if (x.kind !== 'each') {
    // The button that steps down, or a centred lever's other way (no stepping).
    extra.value = null;
    emit('bind', name, { ...plain(now), ...(x.kind === 'down' ? { step: true } : {}), opposite: button(b) });
    return;
  }
  x.got.push(b.channel);
  if (eachAt(x) < x.total) { start(name); return; }
  finishEach(name, x);
}
type EachAsk = { got: number[]; total: number; none?: number };
/** The position being asked for: the buttons found so far, and the one with none. */
const eachAt = (x: EachAsk) => x.got.length + (x.none !== undefined ? 1 : 0);
function finishEach(name: AuxName, x: EachAsk) {
  const now = props.mapping[name];
  extra.value = null;
  if (!now || !x.got.length) return;
  emit('bind', name, {
    ...plain(now), channel: x.got[0], rest: 0, min: 0, max: 1, sign: 1, each: [...x.got],
    ...(x.none !== undefined ? { none: x.none } : {}),
  });
}
/** A radio's switch sent as buttons: the position being asked for sends none (its middle). */
const canSkip = computed(() => extra.value?.kind === 'each' && extra.value.none === undefined && extra.value.total >= 3);
function noButton(name: AuxName) {
  const x = extra.value;
  if (x?.kind !== 'each') return;
  x.none = eachAt(x);
  if (eachAt(x) < x.total) { start(name); return; }
  stop();
  finishEach(name, x);
}

type How = 'hold' | 'round' | 'updown' | 'each';
const HOWS: How[] = ['hold', 'round', 'updown', 'each'];
function howOf(b: Binding): How {
  if (b.each) return 'each';
  if (!b.step) return 'hold';
  return b.opposite ? 'updown' : 'round';
}
/** A centred lever (trim, look) or a nudged one (the collective) on one button: a second button
 *  can move it the other way. */
const needsOtherWay = (name: AuxName, b: Binding) => (isCentredAux(name) || isNudgeAux(name)) && !b.hat && !b.opposite && b.min === 0 && b.max === 1;
function assignOtherWay(name: AuxName) {
  extra.value = { kind: 'otherWay' };
  start(name, true);
}
/** Buttons, or a hat stepping it (or a switch already on buttons): they can step or have one per position. */
const onButtons = (b: Binding) => !!b.each || (b.min === 0 && b.max === 1) || (!!b.hat && !!b.step);
/** A hat steps round or up and down only: it has no positions to hold or buttons to list. */
const howsFor = (b: Binding): How[] => (b.hat ? ['round', 'updown'] : HOWS);
function setHow(name: AuxName, e: Event) {
  const b = props.mapping[name];
  if (!b) return;
  const how = (e.target as HTMLSelectElement).value as How;
  if (how === 'hold') emit('bind', name, plain(b));
  else if (how === 'round') emit('bind', name, { ...plain(b), step: true });
  else {
    extra.value = how === 'updown' ? { kind: 'down' } : { kind: 'each', got: [], total: auxSteps(name) };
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
  if (x?.kind === 'otherWay') return t.assignOtherWay(t.auxControls[name]);
  if (x?.kind === 'each') return t.assignEach(t.auxControls[name], positionName(name, eachAt(x), x.total));
  if (half.value) return t.guided.otherWay(inputLabel(half.value, props.axes));
  return assignPrompt(name);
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
  if (b) emit('bind', name, isCentredAux(name) ? invertBinding(b) : { ...b, sign: b.sign === 1 ? -1 : 1 });
}
</script>

<template>
  <template v-for="g in GROUPS" :key="g.key">
    <h2 class="grp">{{ t.setupScreen.groups[g.key] }}</h2>
    <p v-if="g.key === 'all'" class="muted full">{{ t.auxNote }}</p>
    <div v-for="name in g.names" :key="name" class="row" :class="{ hot: moved.has(name) }">
      <div class="what"><AuxDemo v-if="assigning === name || mapping[name]" class="inline-demo" :name="name" :value="assigning === name ? asked : values[name]"
        :asking="assigning !== name ? undefined : half || extra?.kind === 'otherWay' ? -1 : 1" :found="!!candidate" :other-found="!!half || extra?.kind === 'otherWay'" /><div>
        <b>{{ t.auxControls[name] }}</b>
        <span v-if="mapping[name]" class="value">{{ shown(name) }}</span>
        <div class="muted">{{ mapping[name] ? inputLabel(mapping[name]!, axes) : t.notAssigned }}</div>
      </div></div>
      <div class="acts">
        <button class="q" :aria-label="t.setupScreen.help(t.auxControls[name])" @click="help = name">?</button>
        <button v-if="!mapping[name]" :disabled="assigning === name" @click="assign(name)">{{ t.assign }}</button>
        <button v-else :aria-expanded="open === name" @click="open = open === name ? null : name">
          {{ open === name ? t.setupScreen.done : t.setupScreen.edit }}
        </button>
      </div>
      <div v-if="assigning === name" class="found" role="status">
        <span>{{ prompt }}<br><span class="muted">{{ candidate ? t.guided.got(inputLabel(candidate, axes)) : t.waiting }}<template v-if="candidate"> · {{ t.autoNext(countdown) }}</template></span></span>
        <button class="light" :disabled="!candidate && !half" @click="done">{{ t.assignDone }}</button>
        <button v-if="canSkip" :title="t.noButtonNote" @click="noButton(name)">{{ t.noButton }}</button>
        <button @click="cancel">{{ t.cancel }}</button>
      </div>
      <div v-if="open === name && mapping[name]" class="extra">
        <select
          v-if="steppable(name) && onButtons(mapping[name]!)" :aria-label="t.switchHow" :title="t.switchHowNote"
          :value="howOf(mapping[name]!)" @change="setHow(name, $event)"
        >
          <option v-for="h in howsFor(mapping[name]!)" :key="h" :value="h">{{ t.switchHows[h] }}</option>
        </select>
        <select
          v-if="name === 'flightMode' && !mapping[name]!.step && !mapping[name]!.each"
          :aria-label="t.switchLevels" :title="t.switchLevelsNote"
          :value="mapping[name]!.positions?.join(',') ?? ''" @change="setLevels"
        >
          <option v-for="k in LEVELS" :key="k" :value="k">{{ levelName(k) }}</option>
        </select>
        <label v-if="name === 'flightMode' && mapping[name]!.step" :title="t.stepEasyNote">
          <input type="checkbox" :checked="!!mapping[name]!.easy" @change="toggleEasy"> {{ t.stepEasy }}
        </label>
        <button v-if="needsOtherWay(name, mapping[name]!)" :title="t.otherWayNote" @click="assignOtherWay(name)">{{ t.otherWay }}</button>
        <button @click="assign(name)">{{ t.setupScreen.reassign }}</button>
        <button @click="invert(name)">{{ t.invert }}</button>
        <button @click="clear(name)">{{ t.clear }}</button>
      </div>
    </div>
  </template>
  <ControlHelp v-if="help" :name="help" :type="type" @assign="assign(help!)" @close="help = null" />
</template>

<style scoped src="./setupRows.css"></style>
<style scoped>
@container (max-width: 340px) { .inline-demo { display: none; } }
</style>
