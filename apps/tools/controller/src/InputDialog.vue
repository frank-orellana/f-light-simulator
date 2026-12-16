<script setup lang="ts">
// One input in a dialog, in two parts that are stored apart (docs/CONTROLLER_DB.md):
// - its channel in the layout shown: a ChannelFact in that layout, so each browser, OS and
//   connection keeps its own mapping. Set by moving the input, or by picking the channel.
// - the control itself (name, kind, positions, springs back or not, place): the KnownInput,
//   shared by every layout of the controller model.
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { FACT_STATUSES, INPUT_KINDS, type ChannelFact, type FactStatus, type KnownInput, type KnownLayout } from '@f-light/core/controllers/db';
import { mapChannel, type AnyRecord, type RecordKind } from '@f-light/core/controllers/edit';
import { ChannelWatch } from '@f-light/core/controllers/capture';
import { drawnLabel } from '@f-light/core/controllers/drawing';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { t } from './i18n';
import type { LivePad } from './livePads';
import { ownerSource, testedHere } from './records';
import Modal from './Modal.vue';
import Live from './Live.vue';
import { usePadValues } from './padValues';
import { ACTION_GROUPS, actionGroup, actionGroupName, actionName, meter } from './ui';
import type { InputName } from '@f-light/core/input';

const props = defineProps<{
  input: KnownInput; inputs: KnownInput[]; modelName: string;
  layout: KnownLayout | null; layoutText: string; pad?: LivePad; strayPad?: LivePad;
  sys: SystemInfo; busy: boolean;
  /** Where setups saved in the game put this input, when it has no channel here yet. */
  suggest?: { channel: string; installs: number };
  /** The live channel it was opened from: another input can be put on it instead. */
  fromChannel?: string;
}>();
const emit = defineEmits<{
  save: [kind: RecordKind, record: AnyRecord];
  close: [];
  pause: [on: boolean, pad: number];
  layoutHere: [pad: LivePad];
  useSuggestion: [];
  otherInput: [];
}>();
const tr = t.controllerDb;
const ux = tr.ux;
const values = usePadValues();
const HAND: FactStatus[] = ['guessed', 'looked_up'];


// --- The mapping in the layout shown.
/** Raw channels are axes first, then buttons: counts from the connected controller, else the layout. */
const axes = computed(() => props.pad?.axes ?? props.layout?.match.axes ?? 8);
const buttons = computed(() => props.pad?.buttons ?? props.layout?.match.buttons ?? 16);
const channelName = (c: number) => (c >= axes.value ? t.inputNames.button(c - axes.value + 1) : t.inputNames.axis(c + 1));
/** What a channel reads now on the connected controller, to see it while setting it up. */
const liveValue = (c: number) => (props.pad ? values.value.get(props.pad.index)?.[c] : undefined);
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

const by = () => localStorage.getItem('controllerDb.testedBy')?.trim();
/** Saves a fact in the layout shown; a tested one marks the layout tested here too. */
function saveFact(fact: ChannelFact) {
  const l = props.layout;
  if (!l) return;
  const { channels } = mapChannel(l.channels, fact);
  const tested = fact.status === 'tested' ? fact.tested : undefined;
  emit('save', 'layout', { ...l, channels, ...(tested && l.status !== 'shipped' && { status: 'tested', tested }) });
}
const testedNow = () => ({ ...testedHere(props.sys), ...(by() && { by: by()!.slice(0, 200) }) });

// Listening: the channel that moves furthest after pressing Listen is this input's, and moving
// it is the test, so it is mapped straight away as tested. It starts by itself when the input
// has no channel yet in the layout shown and its controller is connected.
const listening = ref(false);
const heard = ref<string | null>(null);
let watcher: ChannelWatch | null = null;
function listen() {
  if (!props.pad || !props.layout) return;
  stopConfirming();
  watcher = new ChannelWatch(props.pad.axes);
  heard.value = null;
  listening.value = true;
  emit('pause', true, props.pad.index);
}
function stopListening() {
  if (listening.value && props.pad) emit('pause', false, props.pad.index);
  listening.value = false;
}

// Confirming a mapping already there: moving the input on its channel marks it tested.
const confirming = ref<ChannelFact | null>(null);
let confirmWatch: ChannelWatch | null = null;
function confirmOnController(c: ChannelFact) {
  if (!props.pad) return;
  stopListening();
  confirmWatch = new ChannelWatch(props.pad.axes);
  confirming.value = c;
  emit('pause', true, props.pad.index);
}
function stopConfirming() {
  if (confirming.value && props.pad) emit('pause', false, props.pad.index);
  confirming.value = null;
}

// Declared after confirming, which listen() reads.
watch([() => props.input.id, () => props.pad?.index], ([id], [was]) => {
  if (id !== was) heard.value = null;
  if (!listening.value && !confirming.value && !mine.value.length) listen();
}, { immediate: true });

watch(() => (props.pad ? values.value.get(props.pad.index) : undefined), (v) => {
  if (!v) return;
  const w = listening.value ? watcher : confirming.value ? confirmWatch : null;
  if (!w) return;
  w.update(v);
  const moved = w.moved();
  const c = listening.value ? moved[0] : moved.includes(confirming.value!.channel) ? confirming.value!.channel : undefined;
  if (c === undefined) return;
  const rest = Math.round((w.guess(c, v[c] ?? 0)?.rest ?? 0) * 1000) / 1000;
  const was = confirming.value;
  const fact: ChannelFact = was
    ? { ...was, rest, status: 'tested', tested: testedNow(), sources: [...was.sources, ownerSource(`moved it: ${channelName(c)}`)] }
    : { input: props.input.id, channel: c, rest, status: 'tested', tested: testedNow(), sources: [ownerSource(`moved it: ${channelName(c)}`)] };
  stopListening();
  stopConfirming();
  saveFact(fact);
  heard.value = channelName(c);
  Object.assign(map, { channel: c, invert: fact.sign === -1, hat: fact.hat ?? '' });
});
onBeforeUnmount(() => { stopListening(); stopConfirming(); });

// Picking the channel by hand: saved as guessed, until it is confirmed on the controller.
const replaces = computed(() => (map.channel >= 0 ? holder(map.channel) : []));
/** The same mapping is already saved: saving it again would only lose its status. */
const same = computed(() => mine.value.some((c) => c.channel === map.channel && (c.hat ?? '') === map.hat
  && (c.sign === -1) === map.invert));
function saveMapping() {
  if (!props.layout || map.channel < 0 || same.value) return;
  const hat = props.input.kind === 'hat' && map.hat ? map.hat : undefined;
  heard.value = null;
  saveFact({
    input: props.input.id, channel: map.channel, ...(hat && { hat }), ...(map.invert && { sign: -1 as const }),
    status: 'guessed', sources: [ownerSource(`picked by hand: ${channelName(map.channel)}`)],
  });
}
const unmap = (c: ChannelFact) => props.layout && emit('save', 'layout', { ...props.layout, channels: props.layout.channels.filter((x) => x !== c) });

// --- Its default actions, shared by every layout: saved at once, as in the inputs table.
function addAction(name: string) {
  const i = props.input;
  if (!name || i.actions.some((a) => a.name === name)) return;
  emit('save', 'input', { ...i, actions: [...i.actions, { name: name as InputName, status: 'guessed', sources: [ownerSource()] }] });
}
const dropAction = (name: string) => emit('save', 'input', { ...props.input, actions: props.input.actions.filter((a) => a.name !== name) });

// --- The control itself, shared by every layout.
const letGoOf = (i: KnownInput): '' | 'back' | 'stays' => {
  const v = i.kind === 'stick' ? i.selfCentring : i.momentary;
  return v === undefined ? '' : v ? 'back' : 'stays';
};
const form = reactive({ label: '', short: '', kind: 'button' as KnownInput['kind'], positions: 2, where: '', x: '', y: '', status: 'guessed' as FactStatus, stick: '', axis: '', letGo: '' as '' | 'back' | 'stays' });
const formSnapshot = (i: KnownInput) => ({
  label: i.label, short: i.short?.trim() || drawnLabel({ ...i, short: undefined }).slice(0, 8), kind: i.kind,
  positions: i.positions ?? 2, where: i.where ?? '', x: i.at ? String(i.at.x) : '', y: i.at ? String(i.at.y) : '',
  status: i.status, stick: i.stick ?? '', axis: i.axis ?? '', letGo: letGoOf(i),
});
const savedForm = ref('');
watch(() => props.input, (i) => {
  const next = formSnapshot(i);
  const snapshot = JSON.stringify(next);
  if (snapshot === savedForm.value) return;
  Object.assign(form, next);
  savedForm.value = snapshot;
}, { immediate: true });
const hasUnsavedChanges = computed(() => JSON.stringify({ ...form }) !== savedForm.value);
const confirmClose = () => !hasUnsavedChanges.value || window.confirm(tr.discardUnsavedInput);
function saveInput(closeAfter = false) {
  const i = props.input;
  const x = Number(form.x), y = Number(form.y);
  const at = form.x !== '' && form.y !== '' && Number.isFinite(x) && Number.isFinite(y)
    ? { x: Math.min(200, Math.max(0, x)), y: Math.min(120, Math.max(0, y)) } : undefined;
  const v = form.letGo === '' ? undefined : form.letGo === 'back';
  emit('save', 'input', {
    ...i, label: form.label.trim().slice(0, 200) || i.label, short: form.short.trim().slice(0, 8) || undefined, kind: form.kind,
    positions: form.kind === 'switch' && form.positions >= 2 ? form.positions : undefined,
    where: form.where.trim() || undefined, at, status: HAND.includes(form.status) ? form.status : i.status,
    stick: form.kind === 'stick' ? (form.stick || undefined) as KnownInput['stick'] : undefined,
    axis: form.kind === 'stick' ? (form.axis || undefined) as KnownInput['axis'] : undefined,
    ...(form.kind === 'stick' ? { selfCentring: v, momentary: undefined } : { momentary: v, selfCentring: undefined }),
  });
  if (closeAfter) emit('close');
}
</script>

<template>
  <Modal :title="input.label" :subtitle="`${modelName} · ${tr.kinds[input.kind]}`" :before-close="confirmClose" wide @close="emit('close')">
    <section class="part">
      <div class="spread">
        <h3>{{ tr.mapTitle }}</h3>
        <span class="small muted help" :title="tr.mapScope">{{ ux.onlyThisLayout }}</span>
      </div>
      <template v-if="layout">
        <p class="small muted">{{ layoutText }}</p>
        <ul class="channel-list">
          <li v-for="c in mine" :key="`${c.channel}-${c.hat ?? ''}`">
            <code>{{ channelName(c.channel) }}</code><span v-if="c.hat" class="small muted">({{ tr.hat }} {{ c.hat }})</span><span v-if="c.sign === -1" class="small muted">({{ tr.inverted }})</span>
            <Live><span v-if="liveValue(c.channel) !== undefined" class="live-value" :title="ux.liveValue(channelName(c.channel))">
              <span class="meter"><i :style="meter(liveValue(c.channel)!, c.channel >= axes)" /></span><span class="v">{{ liveValue(c.channel)!.toFixed(2) }}</span></span></Live>
            <span :class="['pill', c.status]" :title="tr.tips.status">{{ tr.status[c.status] }}</span>
            <span class="grow" />
            <template v-if="confirming === c">
              <span class="listen small" role="status"><span class="dot" />{{ ux.confirmMove(input.label, channelName(c.channel)) }}</span>
              <button type="button" class="sm" @click="stopConfirming">{{ tr.cancel }}</button>
            </template>
            <button v-else-if="pad && HAND.includes(c.status)" type="button" class="sm primary" :title="tr.tips.confirmMapping" @click="confirmOnController(c)">{{ ux.confirmMapping }}</button>
            <button type="button" class="sm ghost danger" :title="tr.tips.unmap" @click="unmap(c)">{{ tr.unmap }}</button>
          </li>
          <li v-if="!mine.length" class="muted">{{ tr.notMappedHere(input.label) }}</li>
        </ul>

        <p v-if="suggest && !mine.length" class="callout info small row">
          <span class="grow">{{ ux.hintHere(suggest.channel, suggest.installs) }}</span>
          <button type="button" class="sm" :disabled="busy" :title="tr.tips.useHint" @click="stopListening(); emit('useSuggestion')">{{ ux.useHint }}</button>
        </p>
        <div class="way">
          <h4>① {{ tr.byMoving }}</h4>
          <template v-if="pad">
            <div v-if="listening" class="listen" role="status">
              <span class="dot" /><span class="grow">{{ tr.listening(input.label) }}</span>
              <button type="button" class="sm" @click="stopListening">{{ tr.cancel }}</button>
            </div>
            <div v-else class="row">
              <button type="button" class="primary" :title="tr.tips.listen" @click="listen">◉ {{ tr.listen }}</button>
              <span v-if="heard" class="notice small" role="status">{{ ux.mappedTested(heard) }}</span>
              <span v-else class="small muted">{{ ux.listenHelp }}</span>
            </div>
          </template>
          <p v-else class="small muted">{{ tr.connectToListen }}</p>
        </div>

        <div class="way">
          <h4>② {{ tr.byHand }}</h4>
          <div class="fields">
            <label class="field" :title="tr.tips.pickChannel">{{ tr.channelCol }}
              <select v-model.number="map.channel">
                <option :value="-1">{{ tr.pickChannel }}</option>
                <optgroup :label="tr.axesGroup"><option v-for="o in options.slice(0, axes)" :key="o.c" :value="o.c">{{ o.text }}</option></optgroup>
                <optgroup :label="tr.buttonsGroup"><option v-for="o in options.slice(axes)" :key="o.c" :value="o.c">{{ o.text }}</option></optgroup>
              </select>
            </label>
            <Live><span v-if="map.channel >= 0 && liveValue(map.channel) !== undefined" class="live-value" :title="ux.liveValue(channelName(map.channel))">
              <span class="meter"><i :style="meter(liveValue(map.channel)!, map.channel >= axes)" /></span><span class="v">{{ liveValue(map.channel)!.toFixed(2) }}</span></span></Live>
            <label v-if="input.kind === 'hat'" class="field" :title="tr.tips.hatWay">{{ tr.hatWay }}
              <select v-model="map.hat"><option value="" /><option value="x">x</option><option value="y">y</option></select>
            </label>
            <label v-if="map.channel >= 0 && map.channel < axes" class="check" :title="tr.tips.invert"><input v-model="map.invert" type="checkbox"> {{ tr.invert }}</label>
          </div>
        </div>
        <p v-if="replaces.length" class="callout warn small">{{ tr.replaces(channelName(map.channel), replaces.join(', ')) }}</p>
        <div class="spread">
          <button v-if="fromChannel" type="button" class="sm ghost" @click="stopListening(); emit('otherInput')">{{ ux.otherInput(fromChannel) }}</button>
          <span v-if="same" class="small muted" role="status">{{ ux.alreadyMapped(channelName(map.channel)) }}</span>
          <span v-else-if="map.channel >= 0" class="small muted" role="status">{{ ux.savesGuessedHand }}</span>
          <span v-else />
          <button type="button" class="primary" :disabled="map.channel < 0 || same || busy" :title="tr.tips.saveMapping" @click="saveMapping">
            {{ map.channel < 0 ? tr.pickChannel : tr.saveMapping(channelName(map.channel)) }}</button>
        </div>
      </template>
      <template v-else>
        <p class="callout warn small">{{ tr.noLayoutYet }}</p>
        <div v-if="strayPad"><button type="button" class="primary" :title="tr.tips.layoutHere" @click="emit('layoutHere', strayPad)">{{ tr.layoutHere }}</button></div>
      </template>
    </section>

    <section class="part">
      <div class="spread">
        <h3 :title="tr.tips.addAction">{{ tr.actions }}</h3>
        <span class="small muted help" :title="tr.controlScope">{{ ux.everyLayout }}</span>
      </div>
      <div class="row" style="gap: 4px">
        <span v-for="a in input.actions" :key="a.name" :class="['chip', a.status]">
          {{ actionName(a.name) }}<span v-if="actionGroup(a.name) !== 'sticks'" class="tag">{{ actionGroupName(actionGroup(a.name)) }}</span>
          <button type="button" :aria-label="tr.removeAction(actionName(a.name))" @click="dropAction(a.name)">✕</button>
        </span>
        <select class="add-chip" :aria-label="tr.addAction" :title="tr.tips.addAction" :disabled="busy" @change="addAction(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
          <option value="">＋ {{ tr.addAction }}</option>
          <optgroup v-for="g in ACTION_GROUPS" :key="g.key" :label="actionGroupName(g.key)">
            <option v-for="n in g.names" :key="n" :value="n" :disabled="input.actions.some((a) => a.name === n)">{{ actionName(n) }}</option>
          </optgroup>
        </select>
      </div>
    </section>

    <section class="part">
      <div class="spread">
        <h3>{{ tr.controlTitle(modelName) }}</h3>
        <span class="small muted help" :title="tr.controlScope">{{ ux.everyLayout }}</span>
      </div>
      <div class="fields">
        <label class="field" :title="ux.colInputNameTip">{{ ux.colInputName }} <input v-model="form.label" maxlength="200"></label>
        <label class="field" :title="tr.tips.shortName">{{ ux.shortName }} <input v-model="form.short" maxlength="8" :placeholder="drawnLabel({ ...input, label: form.label || input.label, short: undefined })" style="width: 90px"></label>
        <label class="field" :title="tr.kindTips[form.kind]">{{ tr.kind }}
          <select v-model="form.kind"><option v-for="k in INPUT_KINDS" :key="k" :value="k" :title="tr.kindTips[k]">{{ tr.kinds[k] }}</option></select></label>
        <label class="field" :title="tr.tips.letGo">{{ tr.whenLetGo }}
          <select v-model="form.letGo"><option value="">{{ tr.notSet }}</option><option value="back">{{ tr.springsBack }}</option><option value="stays">{{ tr.staysPut }}</option></select></label>
        <label v-if="form.kind === 'switch'" class="field" :title="tr.tips.positions">{{ tr.positions }} <input v-model.number="form.positions" type="number" min="2" max="6"></label>
        <label v-if="form.kind === 'stick'" class="field" :title="tr.tips.stick">{{ tr.stickSide }} <select v-model="form.stick"><option value="" /><option value="left">{{ tr.left }}</option><option value="right">{{ tr.right }}</option></select></label>
        <label v-if="form.kind === 'stick' && form.stick" class="field" :title="tr.tips.stick">{{ tr.stickAxis }} <select v-model="form.axis"><option value="" /><option value="x">x</option><option value="y">y</option></select></label>
        <p class="callout small full">{{ tr.kindTips[form.kind] }}</p>
        <label class="field">{{ tr.where }} <input v-model="form.where" maxlength="200"></label>
        <label class="field" :title="tr.tips.place">{{ tr.place }} <span class="row"><input v-model="form.x" size="3" inputmode="numeric" aria-label="x" style="width: 64px"> <input v-model="form.y" size="3" inputmode="numeric" aria-label="y" style="width: 64px"></span></label>
        <label class="field" :title="tr.tips.status">{{ tr.statusLabel }}
          <select v-model="form.status"><option v-for="s in FACT_STATUSES" :key="s" :value="s" :disabled="!HAND.includes(s) && s !== input.status">{{ tr.status[s] }}</option></select><span class="small muted">{{ ux.statusHand }}</span></label>
      </div>
      <div class="spread">
        <span />
        <div class="row">
          <button type="button" :disabled="busy" :title="tr.tips.saveControl" @click="saveInput()">{{ tr.saveControl }}</button>
          <button type="button" class="primary" :disabled="busy" @click="saveInput(true)">{{ tr.saveAndExit }}</button>
        </div>
      </div>
    </section>
  </Modal>
</template>
