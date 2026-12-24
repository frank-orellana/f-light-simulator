<script setup lang="ts">
// The flying controls in controller setup: each one's live value and input, Assign when not
// set, and behind Edit: dead zone, Reassign, Invert and Clear. ? explains the control.
import { computed, ref } from 'vue';
import {
  AUX_NAMES, CONTROL_NAMES, POWER_MIDDLES, powerMiddle, readControls, withMiddle,
  type AuxName, type Binding, type ControlName, type Mapping, type PowerMiddle,
} from '@f-light/core/input';
import { powerSpringsBack, type ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';
import { inputLabel } from './inputLabel';
import { askWave } from './askWave';
import { raw } from './live';
import { useStickAssign } from './useStickAssign';
import { useMovedInputs } from './movedInputs';
import ControlHelp from './ControlHelp.vue';
import ControlDemo from './ControlDemo.vue';
import Dropdown from './Dropdown.vue';
import Live from './Live.vue';

/** none: the stick controls this controller does not have. */
const props = defineProps<{ mapping: Mapping; axes: number; type: ControllerType; none: ControlName[] }>();
/** dead: the new dead zone, a share of travel each side of rest. bind: a new binding, or
 *  undefined to clear it. none: the controller has (has: true) or lacks the control. */
const emit = defineEmits<{
  invert: [name: ControlName]; dead: [name: ControlName, dead: number]; bind: [name: ControlName, binding: Binding | undefined];
  none: [name: ControlName, has: boolean];
}>();
/** What an unbound control's row says: not on this controller, or not set yet. */
const unboundText = (name: ControlName) => (props.none.includes(name) ? t.notOnController : t.setupScreen.notSet);

const values = computed(() => readControls(raw.value, props.mapping));
/** Controls whose input is being moved: their row lights up for a moment. */
const moved = useMovedInputs(() => props.mapping).controls;
/** A stick that rests a little off centre (worn or loose) reads as centre within its dead zone. */
const deadPercent = (name: ControlName) => Math.round((props.mapping[name]?.dead ?? 0) * 100);
const setDead = (name: ControlName, e: Event) => emit('dead', name, Number((e.target as HTMLInputElement).value) / 100);
/** Power on a gamepad's stick, which springs back to its middle. */
const springy = (name: ControlName) => name === 'throttle' && powerSpringsBack(props.mapping.throttle, props.type);
const setMiddle = (middle: PowerMiddle) => emit('bind', 'throttle', withMiddle(props.mapping.throttle!, middle));
/** The value bar: from the centre for a centred control, from the left for power. */
function bar(name: ControlName) {
  const v = values.value[name];
  if (name === 'throttle') return { left: '0%', width: `${v * 100}%` };
  return { left: `${v < 0 ? 50 + v * 50 : 50}%`, width: `${Math.abs(v) * 50}%` };
}

const open = ref<ControlName | null>(null);
const help = ref<ControlName | null>(null);

// Assigning by moving it, skipping the inputs the other controls use.
function used(name: ControlName) {
  const others = [...CONTROL_NAMES.filter((n) => n !== name), ...AUX_NAMES]
    .map((n) => props.mapping[n]).filter((b): b is Binding => !!b);
  return {
    channels: others.filter((b) => !b.hat).flatMap((b) => [b.channel, ...(b.opposite ? [b.opposite.channel] : []), ...(b.each ?? [])]),
    hats: others.filter((b) => b.hat).map((b) => b.channel + b.hat!),
  };
}
const { assigning, half, found, busy, start, accept, cancel } = useStickAssign(raw, () => props.axes, used);
function assign(name: ControlName) {
  help.value = null;
  open.value = null;
  start(name);
}
function use() {
  const name = assigning.value, b = accept();
  if (name && b) emit('bind', name, b);
}
const prompt = computed(() => {
  const name = assigning.value;
  if (!name) return '';
  if (found.value) return t.setupScreen.found(inputLabel(found.value, props.axes));
  if (half.value) return t.guided.otherWay(inputLabel(half.value, props.axes));
  return t.setupScreen.moveNow(t.guided.steps[name].title);
});
/** The input just moved is another control's: which one, as it is not taken from it. */
const inUse = computed(() => {
  const b = busy.value;
  const user = b && [...CONTROL_NAMES, ...AUX_NAMES].find((n) => {
    const m = n === assigning.value ? undefined : props.mapping[n];
    return m && (m.hat ? m.channel === b.channel && m.hat === b.hat : [m.channel, m.opposite?.channel, ...(m.each ?? [])].includes(b.channel));
  });
  if (!b || !user) return '';
  return t.setupScreen.inUse(inputLabel(b, props.axes), (CONTROL_NAMES as readonly string[]).includes(user) ? t.controls[user as ControlName] : t.auxControls[user as AuxName]);
});
/** The picture of the one being assigned: what was found, live, or going the way asked. */
const asked = computed(() => {
  const name = assigning.value;
  const now = raw.value; // read every frame: also the clock for the wave
  if (!name) return 0;
  return found.value ? readControls(now, { [name]: found.value })[name] : half.value ? -askWave() : askWave();
});
function clear(name: ControlName) {
  open.value = null;
  emit('bind', name, undefined);
}
</script>

<template>
  <h2 class="grp">{{ t.setupScreen.flying }}</h2>
  <div v-for="name in CONTROL_NAMES" :key="name" class="row" :class="{ hot: moved.has(name) }">
    <div class="what">
      <Live><ControlDemo v-if="assigning === name || mapping[name]" class="inline-demo" :name="name" :value="assigning === name ? asked : values[name]" /></Live>
      <div>
        <b>{{ t.controls[name] }}</b>
        <span v-if="mapping[name]" class="value"><Live>{{ values[name].toFixed(2) }}</Live></span>
        <div class="muted">{{ mapping[name] ? inputLabel(mapping[name]!, axes) : unboundText(name) }}</div>
      </div>
    </div>
    <div class="acts">
      <button class="q" :aria-label="t.setupScreen.help(t.controls[name])" @click="help = name">?</button>
      <button v-if="!mapping[name]" :disabled="assigning === name" @click="assign(name)">{{ t.assign }}</button>
      <button v-else :aria-expanded="open === name" @click="open = open === name ? null : name">
        {{ open === name ? t.setupScreen.done : t.setupScreen.edit }}
      </button>
    </div>
    <div v-if="mapping[name]" class="bar"><Live><span :style="bar(name)" /></Live></div>
    <div v-else-if="assigning !== name" class="extra">
      <button class="lnk" @click="emit('none', name, none.includes(name))">
        {{ none.includes(name) ? t.setupScreen.doesHave : t.setupScreen.hasNo(t.guided.sticks[name]) }}
      </button>
    </div>
    <div v-if="assigning === name" class="found" role="status">
      <span>{{ prompt }}</span>
      <span v-if="inUse" class="warn">{{ inUse }}</span>
      <template v-if="found">
        <button class="light" @click="use">{{ t.setupScreen.useIt }}</button>
        <button @click="start(name)">{{ t.guided.tryAgain }}</button>
      </template>
      <button @click="cancel">{{ t.cancel }}</button>
    </div>
    <div v-if="open === name && mapping[name]" class="extra">
      <label v-if="name !== 'throttle' && !mapping[name]!.hat" class="dead">
        {{ t.deadZone(deadPercent(name)) }}
        <input type="range" min="0" max="20" step="1" :value="deadPercent(name)" @input="setDead(name, $event)">
      </label>
      <!-- A gamepad's stick, let go in its middle: no power there, half, or as it was. -->
      <label v-if="springy(name)" class="middle">{{ t.guided.middleTitle }}
        <Dropdown
          :value="powerMiddle(mapping[name]!)" :options="POWER_MIDDLES.map((m) => ({ value: m, text: t.guided.middle[m] }))"
          @change="setMiddle"
        />
      </label>
      <span v-if="springy(name)" class="muted middle-note">{{ t.guided.middleNotes[powerMiddle(mapping[name]!)] }}</span>
      <button @click="assign(name)">{{ t.setupScreen.reassign }}</button>
      <button @click="emit('invert', name)">{{ t.invert }}</button>
      <button @click="clear(name)">{{ t.clear }}</button>
    </div>
  </div>
  <ControlHelp v-if="help" :name="help" :type="type" @assign="assign(help!)" @close="help = null" />
</template>

<style scoped src="./setupRows.css">
.middle { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; flex: 1 1 100%; }
.middle-note { flex: 1 1 100%; }</style>
<style scoped>
@container (max-width: 420px) or (max-height: 420px) { .inline-demo { display: none; } }
</style>
