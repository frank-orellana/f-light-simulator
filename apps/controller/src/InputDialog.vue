<script setup lang="ts">
// One input in a dialog, in two parts that are stored apart (docs/CONTROLLER_DB.md):
// - its channel in the layout shown: a ChannelFact in that layout, so each browser, OS and
//   connection keeps its own mapping. Set by moving the input, or by picking the channel.
// - the control itself (name, kind, positions, springs back or not, place): the KnownInput,
//   shared by every layout of the controller model.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { FACT_STATUSES, INPUT_KINDS, type ChannelFact, type FactStatus, type KnownInput, type KnownLayout } from '@f-light/core/controllers/db';
import { mapChannel, type AnyRecord, type RecordKind } from '@f-light/core/controllers/edit';
import { ChannelWatch } from '@f-light/core/controllers/capture';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { t } from '@web/i18n';
import type { LivePad } from './livePads';
import { ownerSource, testedHere } from './records';

const props = defineProps<{
  input: KnownInput; inputs: KnownInput[]; modelName: string;
  layout: KnownLayout | null; layoutText: string; pad?: LivePad; strayPad?: LivePad;
  values: Map<number, number[]>; sys: SystemInfo; busy: boolean;
}>();
const emit = defineEmits<{
  save: [kind: RecordKind, record: AnyRecord];
  close: [];
  pause: [on: boolean, pad: number];
  layoutHere: [pad: LivePad];
}>();
const tr = t.controllerDb;
const HAND: FactStatus[] = ['guessed', 'looked_up'];

const dlg = ref<HTMLDialogElement>();
onMounted(() => dlg.value?.showModal());
const close = () => dlg.value?.close();

// --- The mapping in the layout shown.
/** Raw channels are axes first, then buttons: counts from the connected controller, else the layout. */
const axes = computed(() => props.pad?.axes ?? props.layout?.match.axes ?? 8);
const buttons = computed(() => props.pad?.buttons ?? props.layout?.match.buttons ?? 16);
const channelName = (c: number) => (c >= axes.value ? t.inputNames.button(c - axes.value + 1) : t.inputNames.axis(c + 1));
const labelOf = (id: string) => props.inputs.find((i) => i.id === id)?.label ?? id;
const mine = computed(() => (props.layout?.channels ?? []).filter((c) => c.input === props.input.id).sort((a, b) => a.channel - b.channel));
const holder = (c: number) => (props.layout?.channels ?? []).filter((x) => x.channel === c && x.input !== props.input.id).map((x) => labelOf(x.input));
const options = computed(() => Array.from({ length: axes.value + buttons.value }, (_, c) => {
  const others = holder(c);
  return { c, text: channelName(c) + (others.length ? ` (${others.join(', ')})` : '') };
}));

const map = reactive({ channel: -1, invert: false, hat: '' as '' | 'x' | 'y' });
watch(() => props.input.id, () => {
  const first = mine.value[0];
  Object.assign(map, { channel: first?.channel ?? -1, invert: first?.sign === -1, hat: first?.hat ?? '' });
}, { immediate: true });

// Listening: the channel that moves furthest after pressing Listen is this input's.
const listening = ref(false);
const heard = ref<{ channel: number; rest: number } | null>(null);
let watcher: ChannelWatch | null = null;
function listen() {
  if (!props.pad) return;
  watcher = new ChannelWatch(props.pad.axes);
  heard.value = null;
  listening.value = true;
  emit('pause', true, props.pad.index);
}
function stopListening() {
  if (listening.value && props.pad) emit('pause', false, props.pad.index);
  listening.value = false;
}
watch(() => (props.pad ? props.values.get(props.pad.index) : undefined), (v) => {
  if (!listening.value || !watcher || !v) return;
  watcher.update(v);
  const c = watcher.moved()[0];
  if (c === undefined) return;
  const g = watcher.guess(c, v[c] ?? 0);
  heard.value = { channel: c, rest: Math.round((g?.rest ?? 0) * 1000) / 1000 };
  map.channel = c;
  stopListening();
});
watch(() => map.channel, (c) => { if (heard.value && heard.value.channel !== c) heard.value = null; });
onBeforeUnmount(stopListening);

const replaces = computed(() => (map.channel >= 0 ? holder(map.channel) : []));
const by = () => localStorage.getItem('controllerDb.testedBy')?.trim();
function saveMapping() {
  const l = props.layout;
  if (!l || map.channel < 0) return;
  const hat = props.input.kind === 'hat' && map.hat ? map.hat : undefined;
  const live = heard.value?.channel === map.channel;
  const tested = live ? { ...testedHere(props.sys), ...(by() && { by: by()!.slice(0, 200) }) } : undefined;
  const fact: ChannelFact = {
    input: props.input.id, channel: map.channel, ...(hat && { hat }), ...(map.invert && { sign: -1 as const }),
    ...(live ? { rest: heard.value!.rest } : {}),
    status: live ? 'tested' : 'guessed', ...(tested && { tested }),
    sources: [ownerSource(live ? `moved it: ${channelName(map.channel)}` : `picked by hand: ${channelName(map.channel)}`)],
  };
  const { channels } = mapChannel(l.channels, fact);
  emit('save', 'layout', { ...l, channels: [...channels, fact], ...(live && l.status !== 'shipped' && { status: 'tested', tested }) });
  heard.value = null;
}
const unmap = (c: ChannelFact) => props.layout && emit('save', 'layout', { ...props.layout, channels: props.layout.channels.filter((x) => x !== c) });

// --- The control itself, shared by every layout.
const letGoOf = (i: KnownInput): '' | 'back' | 'stays' => {
  const v = i.kind === 'stick' ? i.selfCentring : i.momentary;
  return v === undefined ? '' : v ? 'back' : 'stays';
};
const form = reactive({ label: '', kind: 'button' as KnownInput['kind'], positions: 2, where: '', x: '', y: '', status: 'guessed' as FactStatus, stick: '', axis: '', letGo: '' as '' | 'back' | 'stays' });
watch(() => props.input, (i) => Object.assign(form, {
  label: i.label, kind: i.kind, positions: i.positions ?? 2, where: i.where ?? '', x: i.at ? String(i.at.x) : '', y: i.at ? String(i.at.y) : '',
  status: i.status, stick: i.stick ?? '', axis: i.axis ?? '', letGo: letGoOf(i),
}), { immediate: true });
function saveInput() {
  const i = props.input;
  const x = Number(form.x), y = Number(form.y);
  const at = form.x !== '' && form.y !== '' && Number.isFinite(x) && Number.isFinite(y)
    ? { x: Math.min(200, Math.max(0, x)), y: Math.min(120, Math.max(0, y)) } : undefined;
  const v = form.letGo === '' ? undefined : form.letGo === 'back';
  emit('save', 'input', {
    ...i, label: form.label.trim().slice(0, 200) || i.label, kind: form.kind,
    positions: form.kind === 'switch' && form.positions >= 2 ? form.positions : undefined,
    where: form.where.trim() || undefined, at, status: HAND.includes(form.status) ? form.status : i.status,
    stick: form.kind === 'stick' ? (form.stick || undefined) as KnownInput['stick'] : undefined,
    axis: form.kind === 'stick' ? (form.axis || undefined) as KnownInput['axis'] : undefined,
    ...(form.kind === 'stick' ? { selfCentring: v, momentary: undefined } : { momentary: v, selfCentring: undefined }),
  });
}
</script>

<template>
  <dialog ref="dlg" class="dlg" :aria-label="input.label" @close="emit('close')">
    <header class="dlg-head">
      <h2>{{ input.label }}</h2>
      <button type="button" :title="tr.tips.closeDialog" :aria-label="tr.closeDialog" @click="close">×</button>
    </header>

    <section class="part">
      <h3>{{ tr.mapTitle }}</h3>
      <p class="muted small">{{ tr.mapScope }}</p>
      <template v-if="layout">
        <p class="small"><span class="muted">{{ tr.layoutWord }}</span> {{ layoutText }}</p>
        <ul class="channels">
          <li v-for="c in mine" :key="`${c.channel}-${c.hat ?? ''}`">
            <code>{{ channelName(c.channel) }}</code><span v-if="c.hat"> ({{ tr.hat }} {{ c.hat }})</span><span v-if="c.sign === -1"> ({{ tr.inverted }})</span>
            <span :class="['status', c.status]">{{ tr.status[c.status] }}</span>
            <button type="button" :title="tr.tips.unmap" @click="unmap(c)">{{ tr.unmap }}</button>
          </li>
          <li v-if="!mine.length" class="muted">{{ tr.notMappedHere(input.label) }}</li>
        </ul>

        <div class="way">
          <h4>{{ tr.byMoving }}</h4>
          <template v-if="pad">
            <button v-if="!listening" type="button" class="primary" :title="tr.tips.listen" @click="listen">{{ tr.listen }}</button>
            <template v-else>
              <span class="notice">{{ tr.listening(input.label) }}</span>
              <button type="button" @click="stopListening">{{ tr.cancel }}</button>
            </template>
            <p v-if="heard" class="notice small">{{ tr.heard(channelName(heard.channel)) }}</p>
          </template>
          <p v-else class="muted small">{{ tr.connectToListen }}</p>
        </div>

        <div class="way form">
          <h4>{{ tr.byHand }}</h4>
          <label :title="tr.tips.pickChannel">{{ tr.channelCol }}
            <select v-model.number="map.channel">
              <option :value="-1">{{ tr.pickChannel }}</option>
              <optgroup :label="tr.axesGroup"><option v-for="o in options.slice(0, axes)" :key="o.c" :value="o.c">{{ o.text }}</option></optgroup>
              <optgroup :label="tr.buttonsGroup"><option v-for="o in options.slice(axes)" :key="o.c" :value="o.c">{{ o.text }}</option></optgroup>
            </select>
          </label>
          <label v-if="input.kind === 'hat'" :title="tr.tips.hatWay">{{ tr.hat }}
            <select v-model="map.hat"><option value="" /><option value="x">x</option><option value="y">y</option></select>
          </label>
          <label v-if="map.channel >= 0 && map.channel < axes" class="check" :title="tr.tips.invert"><input v-model="map.invert" type="checkbox"> {{ tr.inverted }}</label>
        </div>
        <p v-if="replaces.length" class="problem small">{{ tr.replaces(channelName(map.channel), replaces.join(', ')) }}</p>
        <div class="row">
          <button type="button" class="primary" :disabled="map.channel < 0 || busy" :title="tr.tips.saveMapping" @click="saveMapping">
            {{ tr.saveMapping(channelName(Math.max(0, map.channel))) }}</button>
          <span class="muted small">{{ heard?.channel === map.channel ? tr.savesTested : tr.savesGuessed }}</span>
        </div>
      </template>
      <template v-else>
        <p class="problem small">{{ tr.noLayoutYet }}</p>
        <button v-if="strayPad" type="button" class="primary" :title="tr.tips.layoutHere" @click="emit('layoutHere', strayPad)">{{ tr.layoutHere }}</button>
      </template>
    </section>

    <section class="part form">
      <h3>{{ tr.controlTitle(modelName) }}</h3>
      <p class="muted small wide">{{ tr.controlScope }}</p>
      <label>{{ tr.input }} <input v-model="form.label" maxlength="200"></label>
      <label :title="tr.kindTips[form.kind]">{{ tr.kind }}
        <select v-model="form.kind"><option v-for="k in INPUT_KINDS" :key="k" :value="k" :title="tr.kindTips[k]">{{ tr.kinds[k] }}</option></select></label>
      <label :title="tr.tips.letGo">{{ tr.whenLetGo }}
        <select v-model="form.letGo"><option value="">{{ tr.notSet }}</option><option value="back">{{ tr.springsBack }}</option><option value="stays">{{ tr.staysPut }}</option></select></label>
      <label v-if="form.kind === 'switch'" :title="tr.tips.positions">{{ tr.positions }} <input v-model.number="form.positions" type="number" min="2" max="6"></label>
      <label v-if="form.kind === 'stick'">{{ tr.stickSide }} <select v-model="form.stick"><option value="" /><option value="left">{{ tr.left }}</option><option value="right">{{ tr.right }}</option></select></label>
      <label v-if="form.kind === 'stick'">{{ tr.stickAxis }} <select v-model="form.axis"><option value="" /><option value="x">x</option><option value="y">y</option></select></label>
      <p class="muted small wide">{{ tr.kindTips[form.kind] }}</p>
      <label>{{ tr.where }} <input v-model="form.where" maxlength="200"></label>
      <label>{{ tr.place }} <span class="row"><input v-model="form.x" size="3" inputmode="numeric"> <input v-model="form.y" size="3" inputmode="numeric"></span></label>
      <label>{{ tr.statusLabel }}
        <select v-model="form.status"><option v-for="s in FACT_STATUSES" :key="s" :value="s" :disabled="!HAND.includes(s) && s !== input.status">{{ tr.status[s] }}</option></select></label>
      <div class="row wide">
        <button type="button" :disabled="busy" :title="tr.tips.saveControl" @click="saveInput">{{ tr.saveControl }}</button>
      </div>
    </section>
  </dialog>
</template>
