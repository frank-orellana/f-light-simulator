<script setup lang="ts">
// The game's guided calibration for the sticks only (useCalibration, as in GuidedCalibration.vue):
// move everything, let go, then power, yaw, pitch and roll one at a time. What it finds goes
// into the layout shown as tested; the other inputs are mapped as before.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { DEFAULT_STICK_MODE, isCentred, readCentred, readThrottle, STICK_MODES, type Binding, type ControlName, type Mapping, type StickMode } from '@f-light/core/input';
import type { ControllerType } from '@f-light/core/profile';
import { useCalibration } from '@web/ui/useCalibration';
import ControlDemo from '@web/ui/ControlDemo.vue';
import { t } from './i18n';
import Live from './Live.vue';
import Modal from './Modal.vue';
import { usePadValues } from './padValues';

const props = defineProps<{
  pad: number; axes: number; type: ControllerType;
  /** A channel's name as the page shows it, e.g. "Axis 3". */
  channelName: (c: number) => string;
}>();
const emit = defineEmits<{ done: [mapping: Mapping, mode: StickMode]; close: [] }>();
const g = t.controllerDb.ux.guided;
const tr = t.controllerDb;

const values = usePadValues();
const raw = computed(() => values.value.get(props.pad) ?? []);
/** Only radios and gamepads have two sticks: their mode says which stick does what. */
const asksMode = props.type === 'radio' || props.type === 'gamepad';
const mode = ref<StickMode>(DEFAULT_STICK_MODE);
const modal = ref<InstanceType<typeof Modal>>();

/** A gamepad stick that springs back, picked for power: kept only with Next. */
const springy = (name: ControlName, b: Binding) =>
  props.type === 'gamepad' && name === 'throttle' && !b.hat && b.channel < props.axes && isCentred(b);
const cal = useCalibration(raw, () => props.axes, (m) => { emit('done', m, asksMode ? mode.value : DEFAULT_STICK_MODE); modal.value?.close(); }, springy);
const { step, current, candidate, half, oneWay, swept, countdown, canAdvance } = cal;
const stop = watch(values, cal.update);
onBeforeUnmount(stop);
cal.start();

const title = computed(() => (step.value === 1 ? g.range : step.value === 2 ? g.rest : current.value ? g.steps[current.value] : g.range));
const found = computed(() => {
  const b = candidate.value;
  if (!b) return '';
  const name = b.hat ? `${props.channelName(b.channel)} ${b.hat}` : props.channelName(b.channel);
  return half.value ? g.foundBoth(props.channelName(half.value.channel), name) : g.found(name);
});
const demo = (v: number[]) => {
  const b = candidate.value;
  if (!b || !current.value) return 0;
  return current.value === 'throttle' ? readThrottle(v, b) : readCentred(v, b);
};
function back() { if (!cal.back()) modal.value?.close(); }
</script>

<template>
  <Modal ref="modal" :title="g.title" :subtitle="g.progress(step, 6)" @close="emit('close')">
    <div class="stack">
      <label v-if="asksMode && step <= 2" class="field">{{ g.mode }}
        <select v-model.number="mode"><option v-for="m in STICK_MODES" :key="m" :value="m">{{ g.modeN(m) }}</option></select>
      </label>
      <h3>{{ title.title }}</h3>
      <p class="muted">{{ title.text }}</p>
      <p v-if="step === 1" class="small" :class="swept ? '' : 'faint'">{{ swept ? g.sweptNext(countdown) : g.sweeping }}</p>
      <template v-else-if="step >= 3">
        <p v-if="oneWay" class="small">{{ g.oneWay }}</p>
        <p v-if="candidate" class="small"><strong>{{ found }}</strong> · {{ springy(current!, candidate) ? g.springy : g.next(countdown) }}</p>
        <p v-else class="small faint">{{ g.waiting }}</p>
        <Live v-if="candidate && current"><div style="max-width: 160px"><ControlDemo :name="current" :value="demo(raw)" /></div></Live>
      </template>
    </div>
    <template #footer>
      <button type="button" class="ghost" @click="back">{{ step === 1 ? tr.cancel : g.back }}</button>
      <button v-if="step >= 3 && candidate && !oneWay" type="button" class="ghost" :title="g.flipTip" @click="cal.flip()">{{ g.flip }}</button>
      <button v-if="step >= 3" type="button" class="ghost" :title="g.skipTip" @click="cal.skip()">{{ g.skip }}</button>
      <button type="button" class="primary" :disabled="!canAdvance" @click="cal.next()">{{ g.nextButton }}</button>
    </template>
  </Modal>
</template>
