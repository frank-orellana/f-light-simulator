<script setup lang="ts">
// Recording a controller (docs/CONTROLLER_DB.md, "Record"): it asks for each input, one move at a
// time, reads what the browser gives for it (core record.ts), and says what that changes in the
// mapping before anything is saved: the one for this browser, or for any. The controller does not move the page's focus meanwhile.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { BrowserMapping, ControllerDb, KnownInput } from '@f-light/core/controllers/db';
import { resolvedChannels } from '@f-light/core/controllers/layouts';
import { applyRecording, movesOf, Recorder } from '@f-light/core/controllers/record';
import type { SystemInfo } from '@f-light/core/controllers/system';
import Live from '@web/ui/Live.vue';
import { t } from './i18n';
import type { LivePad } from './livePads';
import { usePadValues } from './padValues';
import { ownerSource, testedByMe } from './records';
import { channelName as nameOf, meter, whenText } from './ui';

const props = defineProps<{
  db: ControllerDb; inputs: KnownInput[]; where: string; pad: LivePad; sys: SystemInfo; busy: boolean;
  /** The mappings it can go into, the likeliest first; one not made yet is, once it is saved. */
  into: BrowserMapping[];
}>();
const emit = defineEmits<{
  pause: [on: boolean, pad: number];
  /** The input asked for, to light it on the drawing. */
  asks: [id: string | undefined];
  save: [mapping: BrowserMapping];
  /** An input the controller has and this list does not. */
  capture: [mapping: BrowserMapping];
  close: [];
}>();
const tr = t.controllerDb;
const rx = tr.ux.record;
const values = usePadValues();
const live = computed(() => values.value.get(props.pad.index) ?? []);

const mappingId = ref(props.into[0].id);
const mapping = computed(() => props.into.find((m) => m.id === mappingId.value) ?? props.into[0]);
/** What it reads until now, with what comes from the mapping for any browser. */
const had = computed(() => resolvedChannels(props.db, mapping.value));
const newRecorder = () => new Recorder(props.inputs, new Map(had.value.map((c) => [c.input, c.channel])));
let recorder = newRecorder();
const step = ref<'ready' | 'moves' | 'review'>('ready');
/** Where the recorder is: replaced only when it moves on, so the page rests between. */
const at = shallowRef({ input: 0, move: 0 });
const input = computed(() => props.inputs[at.value.input] as KnownInput | undefined);
const moves = computed(() => (input.value ? movesOf(input.value) : []));
function show() {
  at.value = { input: recorder.at, move: recorder.move };
  if (step.value === 'moves' && !recorder.input) step.value = 'review';
  emit('asks', step.value === 'moves' ? recorder.input?.id : undefined);
}
function start() { recorder = newRecorder(); recorder.start(live.value); step.value = 'moves'; show(); }
function go(i: number) { recorder.go(i, live.value); step.value = 'moves'; show(); }
function skip() { recorder.skip(live.value); show(); }
function finish() { step.value = 'review'; show(); }
watch(live, (v) => { if (step.value === 'moves' && v.length && recorder.update(v, performance.now())) show(); });
onMounted(() => emit('pause', true, props.pad.index));
onBeforeUnmount(() => { emit('pause', false, props.pad.index); emit('asks', undefined); });

const channelName = (c: number) => nameOf(c, props.pad.axes);
/** The channel being read, for what is live; at.value is read so that it follows the recorder. */
const reading = () => (at.value ? recorder.channel : null);
/** at.value is read so that these follow the recorder. */
const isDone = (id: string) => !!at.value && recorder.done.has(id);
const doneCount = computed(() => (at.value ? recorder.done.size : 0));

// The review: what it changes, then what it leaves; saved only from there.
const by = ref(localStorage.getItem('controllerDb.testedBy') ?? '');
watch(by, (v) => localStorage.setItem('controllerDb.testedBy', v.trim()));
const outcome = computed(() => {
  const tested = { ...testedByMe(props.sys), ...(by.value.trim() && { by: by.value.trim().slice(0, 200) }) };
  return at.value && { tested, ...applyRecording(mapping.value.channels, recorder, tested, ownerSource('recorded move by move'), had.value) };
});
const changes = computed(() => outcome.value.results.filter((r) => r.change !== 'same'));
const same = computed(() => outcome.value.results.filter((r) => r.change === 'same'));
const skipped = computed(() => (at.value ? props.inputs.filter((i) => !recorder.done.has(i.id)) : []));
const change = (r: typeof changes.value[number]) => (r.change === 'moved' ? rx.moved(channelName(r.was!.channel), channelName(r.now.channel))
  : r.change === 'turned' ? rx.turned(channelName(r.now.channel)) : rx.new(channelName(r.now.channel)));
function save() {
  const { channels, tested } = outcome.value;
  const m = mapping.value;
  const absent = m.absent?.filter((id) => !recorder.done.has(id)); // it was moved, so it is there
  const all = channels.every((c) => c.status === 'tested' || c.status === 'shipped');
  emit('save', { ...m, channels, absent: absent?.length ? absent : undefined, ...(all && m.status !== 'shipped' && { status: 'tested' as const, tested }) });
}
</script>

<template>
  <section class="record">
    <div class="spread">
      <div><h2>{{ rx.title }}</h2><p class="small muted">{{ where }}</p></div>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="emit('close')">{{ tr.cancel }}</button>
    </div>
    <div class="record-in">
      <div class="record-drawing"><slot name="drawing" /></div>

      <div v-if="step === 'ready'" class="record-step">
        <h3 class="ask">{{ rx.ready }}</h3>
        <ul>
          <li v-for="line in rx.readyList" :key="line">{{ line }}</li>
        </ul>
        <label v-if="into.length > 1" class="field" :title="rx.intoTip">{{ rx.into }}
          <select v-model="mappingId"><option v-for="m in into" :key="m.id" :value="m.id">{{ whenText(m.when) }}</option></select>
          <span class="hint">{{ rx.intoTip }}</span>
        </label>
        <p v-else class="small">{{ rx.into }} <strong>{{ whenText(mapping.when) }}</strong></p>
        <p class="small muted">{{ rx.nothingSaved }}</p>
        <div><button type="button" class="primary big" :disabled="!live.length" :title="rx.tip" @click="start">{{ rx.start }}</button></div>
      </div>

      <div v-else-if="step === 'moves' && input" class="record-step" role="status">
        <p class="small muted">{{ rx.count(at.input + 1, inputs.length) }}</p>
        <h3 class="ask">{{ input.label }}</h3>
        <ol class="record-moves">
          <li v-for="(m, i) in moves" :key="m" :class="{ on: i === at.move, done: i < at.move }">{{ rx.move(input.kind, m) }}</li>
        </ol>
        <p class="small muted">{{ rx.hold }}</p>
        <Live><p class="record-live" aria-hidden="true">
          <template v-if="reading() !== null">
            <code>{{ channelName(reading()!) }}</code> {{ (live[reading()!] ?? 0).toFixed(2) }}
            <span class="meter"><i :style="meter(live[reading()!] ?? 0, reading()! >= pad.axes)" /></span>
          </template>
        </p></Live>
        <div class="row">
          <button type="button" :title="rx.skipTip" @click="skip">{{ rx.skip }}</button>
          <button v-if="at.move" type="button" :title="rx.againTip" @click="go(at.input)">{{ rx.again }}</button>
          <button v-if="doneCount" type="button" :title="rx.finishTip" @click="finish">{{ rx.finish }}</button>
        </div>
      </div>

      <div v-else class="record-step">
        <h3 class="ask">{{ !doneCount ? rx.nothing : changes.length ? rx.changes(changes.length) : rx.allSame }}</h3>
        <ul v-if="changes.length" class="record-changes">
          <li v-for="r in changes" :key="r.input.id"><strong>{{ r.input.label }}</strong><span>{{ change(r) }}</span></li>
        </ul>
        <p v-if="same.length" class="small muted">{{ rx.same(same.map((r) => r.input.label).join(', ')) }}</p>
        <p v-if="skipped.length" class="small muted">{{ rx.skipped(skipped.map((i) => i.label).join(', ')) }}</p>
        <label class="field" :title="tr.tips.testedBy">{{ tr.testedBy }} <input v-model="by" maxlength="200" :placeholder="tr.testedByExample"></label>
        <div class="row">
          <button type="button" class="primary big" :disabled="busy || !doneCount" :title="rx.saveTip" @click="save">{{ rx.save }}</button>
          <button type="button" :title="rx.captureTip" @click="emit('capture', mapping)">{{ rx.capture }}</button>
        </div>
      </div>
    </div>

    <div class="record-list" :aria-label="rx.list">
      <button v-for="(i, n) in inputs" :key="i.id" type="button" class="sm" :disabled="step === 'ready'" :title="rx.goTo(i.label)"
        :class="{ on: step === 'moves' && n === at.input, done: isDone(i.id) }" @click="go(n)">{{ isDone(i.id) ? '✓ ' : '' }}{{ i.label }}</button>
    </div>
  </section>
</template>
