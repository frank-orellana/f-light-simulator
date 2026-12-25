<script setup lang="ts">
// Where one input arrives in one mapping: a cell of the layout's table. Only the channel is changed
// here, by moving the input or by picking the channel; what the input is and does is the same in
// every mapping (InputDialog.vue), and shown to know what is being mapped.
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import type { BrowserMapping, ChannelFact, ControllerDb, FactStatus, KnownInput } from '@f-light/core/controllers/db';
import { ChannelWatch } from '@f-light/core/controllers/capture';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { anyBrowserMapping, canInherit, cellOf, isAnyBrowser, resolvedChannels } from '@f-light/core/controllers/layouts';
import type { SystemInfo } from '@f-light/core/controllers/system';
import Live from '@web/ui/Live.vue';
import { t } from './i18n';
import type { LivePad } from './livePads';
import Modal from './Modal.vue';
import { usePadValues } from './padValues';
import { ownerSource, testedByMe, withFacts } from './records';
import StatusPill from './StatusPill.vue';
import { actionText, channelName as nameOf, meter } from './ui';

const props = defineProps<{
  db: ControllerDb; mapping: BrowserMapping; where: string; input: KnownInput; inputs: KnownInput[];
  /** The connected controller this mapping reads. */
  pad?: LivePad;
  /** The mapping is for this very browser: moving the input tests it. Else pad only shows what it reads. */
  here: boolean;
  /** The controller is connected, and another mapping reads it. */
  elsewhere: boolean;
  sys: SystemInfo; busy: boolean;
  /** Which part of a gamepad it is (gamepadParts). */
  part?: GamepadPart;
  /** Where setups saved in the game put this input, when it has no channel here yet. */
  suggest?: { channel: string; installs: number };
  /** The live channel it was opened from: another input can be put on it instead. */
  fromChannel?: string;
}>();
const emit = defineEmits<{
  save: [mapping: BrowserMapping];
  close: [];
  pause: [on: boolean, pad: number];
  useSuggestion: [];
  otherInput: [];
  /** What it is and does: its own dialog. */
  editInput: [];
}>();
const tr = t.controllerDb;
const ux = tr.ux;
const mx = ux.mapping;
const values = usePadValues();
const HAND: FactStatus[] = ['guessed', 'looked_up'];

/** Raw channels are axes first, then buttons: counts from the connected controller, else the mapping. */
const axes = computed(() => props.pad?.axes ?? props.mapping.when.axes ?? 8);
const buttons = computed(() => props.pad?.buttons ?? props.mapping.when.buttons ?? 16);
const channelName = (c: number) => nameOf(c, axes.value);
/** What a channel reads now on the connected controller, to see it while setting it up. */
const liveValue = (c: number) => (props.pad ? values.value.get(props.pad.index)?.[c] : undefined);
const labelOf = (id: string) => props.inputs.find((i) => i.id === id)?.label ?? id;
const cell = computed(() => cellOf(props.db, props.mapping, props.input.id));
const mine = computed(() => [...cell.value.channels].sort((a, b) => a.channel - b.channel));
const reads = computed(() => resolvedChannels(props.db, props.mapping));
const holder = (c: number) => reads.value.filter((x) => x.channel === c && x.input !== props.input.id).map((x) => labelOf(x.input));
const options = computed(() => Array.from({ length: axes.value + buttons.value }, (_, c) => {
  const others = holder(c);
  return { c, text: channelName(c) + (others.length ? ` (${others.join(', ')})` : '') };
}));

const map = reactive({ channel: -1, invert: false, hat: '' as '' | 'x' | 'y' });
watch(() => props.input.id, () => {
  const first = mine.value[0];
  Object.assign(map, { channel: first?.channel ?? -1, invert: first?.sign === -1, hat: first?.hat ?? '' });
}, { immediate: true });

const saveFact = (fact: ChannelFact) => emit('save', withFacts(props.db, props.mapping, [fact]));

// Listening: the channel that moves furthest after pressing Listen is this input's, and moving
// it is the test, so it is mapped straight away as tested. It starts by itself when the input
// has no channel yet here and its controller is connected.
const listening = ref(false);
const heard = ref<string | null>(null);
let watcher: ChannelWatch | null = null;
function listen() {
  if (!props.pad || !props.here) return;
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

// Confirming a channel already there: moving the input on it marks it tested.
const confirming = ref<ChannelFact | null>(null);
let confirmWatch: ChannelWatch | null = null;
function confirmOnController(c: ChannelFact) {
  if (!props.pad || !props.here) return;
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
  if (!listening.value && !confirming.value && cell.value.source === 'none') listen();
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
  const tested = testedByMe(props.sys), source = ownerSource(`moved it: ${channelName(c)}`);
  const fact: ChannelFact = was
    ? { ...was, rest, status: 'tested', tested, sources: [...was.sources, source].slice(-20) }
    : { input: props.input.id, channel: c, rest, status: 'tested', tested, sources: [source] };
  stopListening();
  stopConfirming();
  saveFact(fact);
  heard.value = channelName(c);
  Object.assign(map, { channel: c, invert: fact.sign === -1, hat: fact.hat ?? '' });
});
onBeforeUnmount(() => { stopListening(); stopConfirming(); });

// Picking the channel by hand: saved as guessed, until it is confirmed on the controller.
const replaces = computed(() => (map.channel >= 0 ? holder(map.channel) : []));
/** The same is already read here: saving it again would only lose its status. */
const same = computed(() => mine.value.some((c) => c.channel === map.channel && (c.hat ?? '') === map.hat
  && (c.sign === -1) === map.invert));
function saveMapping() {
  if (map.channel < 0 || same.value) return;
  const hat = props.input.kind === 'hat' && map.hat ? map.hat : undefined;
  heard.value = null;
  saveFact({
    input: props.input.id, channel: map.channel, ...(hat && { hat }), ...(map.invert && { sign: -1 as const }),
    status: 'guessed', sources: [ownerSource(`picked by hand: ${channelName(map.channel)}`)],
  });
}

// What a browser's own column can say besides a channel: as the default has it, or not there at all.
const isAny = computed(() => isAnyBrowser(props.mapping.when));
const hasDefault = computed(() => {
  const any = anyBrowserMapping(props.db, props.mapping.layoutId);
  return !!any && any.id !== props.mapping.id && canInherit(props.mapping.when, any.when) && any.channels.some((c) => c.input === props.input.id);
});
/** Without its own channels here; a tested one asks first. */
function without(absent: boolean) {
  const own = props.mapping.channels.filter((c) => c.input === props.input.id);
  if (own.some((c) => !HAND.includes(c.status)) && !window.confirm(ux.dropTested(props.input.label))) return;
  stopListening();
  stopConfirming();
  heard.value = null;
  const others = (props.mapping.absent ?? []).filter((id) => id !== props.input.id);
  const now = absent ? [...others, props.input.id] : others;
  emit('save', { ...props.mapping, channels: props.mapping.channels.filter((c) => c.input !== props.input.id), absent: now.length ? now : undefined });
}
</script>

<template>
  <Modal :title="input.label" :subtitle="where" wide @close="emit('close')">
    <section class="part">
      <div class="spread">
        <span class="row small">
          <span class="muted">{{ tr.kinds[input.kind] }}<template v-if="input.positions"> · {{ input.positions }}</template></span>
          <span v-for="a in input.actions" :key="a.name" class="pill plain" :title="mx.actionsTip">{{ actionText(input, a, part) }}</span>
        </span>
        <button type="button" class="sm ghost" :title="tr.tips.editInput" @click="emit('editInput')">✎ {{ mx.editInput }}</button>
      </div>
      <ul class="channel-list">
        <li v-for="c in mine" :key="`${c.channel}-${c.hat ?? ''}`">
          <code>{{ channelName(c.channel) }}</code><span v-if="c.hat" class="small muted">({{ tr.hat }} {{ c.hat }})</span><span v-if="c.sign === -1" class="small muted">({{ tr.inverted }})</span>
          <Live><span v-if="liveValue(c.channel) !== undefined" class="live-value" :title="ux.liveValue(channelName(c.channel))">
            <span class="meter"><i :style="meter(liveValue(c.channel)!, c.channel >= axes)" /></span><span class="v">{{ liveValue(c.channel)!.toFixed(2) }}</span></span></Live>
          <span v-if="cell.source === 'any'" class="small muted help" :title="mx.defaultTip">{{ mx.default }}</span>
          <StatusPill :status="c.status" :sources="c.sources" />
          <span class="grow" />
          <template v-if="confirming === c">
            <span class="listen small" role="status"><span class="dot" />{{ ux.confirmMove(input.label, channelName(c.channel)) }}</span>
            <button type="button" class="sm" :title="tr.tips.stopListening" @click="stopConfirming">{{ tr.cancel }}</button>
          </template>
          <button v-else-if="pad && here && HAND.includes(c.status)" type="button" class="sm primary" :title="tr.tips.confirmMapping" @click="confirmOnController(c)">{{ ux.confirmMapping }}</button>
        </li>
        <li v-if="!mine.length" class="muted">{{ cell.source === 'absent' ? mx.absentHere(input.label) : tr.notMappedHere(input.label) }}</li>
      </ul>
      <div class="row">
        <button v-if="hasDefault && cell.source !== 'any'" type="button" class="sm" :disabled="busy" :title="mx.useDefaultTip" @click="without(false)">{{ mx.useDefault }}</button>
        <button v-else-if="cell.source === 'own'" type="button" class="sm danger" :disabled="busy" :title="tr.tips.unmap" @click="without(false)">{{ tr.unmap }}</button>
        <button v-if="!isAny && cell.source !== 'absent'" type="button" class="sm" :disabled="busy" :title="mx.notHereTip" @click="without(true)">{{ mx.notHere }}</button>
      </div>

      <p v-if="suggest && !mine.length" class="callout info small row">
        <span class="grow">{{ ux.hintHere(suggest.channel, suggest.installs) }}</span>
        <button type="button" class="sm" :disabled="busy" :title="tr.tips.useHint" @click="stopListening(); emit('useSuggestion')">{{ ux.useHint }}</button>
      </p>
      <div class="way">
        <h4>① {{ tr.byMoving }}</h4>
        <template v-if="pad && here">
          <div v-if="listening" class="listen" role="status">
            <span class="dot" /><span class="grow">{{ tr.listening(input.label) }}</span>
            <button type="button" class="sm" :title="tr.tips.stopListening" @click="stopListening">{{ tr.cancel }}</button>
          </div>
          <div v-else class="row">
            <button type="button" class="primary" :title="tr.tips.listen" @click="listen">◉ {{ tr.listen }}</button>
            <span v-if="heard" class="notice small" role="status">{{ ux.mappedTested(heard) }}</span>
            <span v-else class="small muted">{{ ux.listenHelp }}</span>
          </div>
        </template>
        <p v-else class="small muted">{{ pad || elsewhere ? ux.savesGuessedElsewhere : tr.connectToListen }}</p>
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
        <button v-if="fromChannel" type="button" class="sm ghost" :title="tr.tips.otherInput" @click="stopListening(); emit('otherInput')">{{ ux.otherInput(fromChannel) }}</button>
        <span v-if="same" class="small muted" role="status">{{ ux.alreadyMapped(channelName(map.channel)) }}</span>
        <span v-else-if="map.channel >= 0" class="small muted" role="status">{{ ux.savesGuessedHand }}</span>
        <span v-else />
        <button type="button" class="primary" :disabled="map.channel < 0 || same || busy" :title="tr.tips.saveMapping" @click="saveMapping">
          {{ map.channel < 0 ? tr.pickChannel : tr.saveMapping(channelName(map.channel)) }}</button>
      </div>
    </section>
  </Modal>
</template>
