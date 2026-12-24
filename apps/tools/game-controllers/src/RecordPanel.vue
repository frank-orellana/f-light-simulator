<script setup lang="ts">
// Recording a controller (docs/CONTROLLER_DB.md, "Record"): it asks for each input, one move at a
// time, reads what the browser gives for it (core record.ts), and says what that changes in the
// layout before anything is saved. The controller does not move the page's focus meanwhile.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { KnownInput, KnownLayout } from '@f-light/core/controllers/db';
import { applyRecording, movesOf, Recorder } from '@f-light/core/controllers/record';
import type { SystemInfo } from '@f-light/core/controllers/system';
import Live from '@web/ui/Live.vue';
import { t } from './i18n';
import type { LivePad } from './livePads';
import { usePadValues } from './padValues';
import { ownerSource, testedHere } from './records';
import { meter } from './ui';

const props = defineProps<{ inputs: KnownInput[]; layout: KnownLayout; where: string; pad: LivePad; sys: SystemInfo; busy: boolean }>();
const emit = defineEmits<{
  pause: [on: boolean, pad: number];
  /** The input asked for, to light it on the drawing. */
  asks: [id: string | undefined];
  save: [layout: KnownLayout];
  /** An input the controller has and this list does not. */
  capture: [];
  close: [];
}>();
const tr = t.controllerDb;
const rx = tr.ux.record;
const values = usePadValues();
const live = computed(() => values.value.get(props.pad.index) ?? []);

const recorder = new Recorder(props.inputs, new Map(props.layout.channels.map((c) => [c.input, c.channel])));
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
function start() { recorder.start(live.value); step.value = 'moves'; show(); }
function go(i: number) { recorder.go(i, live.value); step.value = 'moves'; show(); }
function skip() { recorder.skip(live.value); show(); }
function finish() { step.value = 'review'; show(); }
watch(live, (v) => { if (step.value === 'moves' && v.length && recorder.update(v, performance.now())) show(); });
onMounted(() => emit('pause', true, props.pad.index));
onBeforeUnmount(() => { emit('pause', false, props.pad.index); emit('asks', undefined); });

const channelName = (c: number) => (c >= props.pad.axes ? t.inputNames.button(c - props.pad.axes + 1) : t.inputNames.axis(c + 1));
/** at.value is read so that these follow the recorder. */
const isDone = (id: string) => !!at.value && recorder.done.has(id);
const doneCount = computed(() => (at.value ? recorder.done.size : 0));

// The review: what it changes, then what it leaves; saved only from there.
const by = ref(localStorage.getItem('controllerDb.testedBy') ?? '');
watch(by, (v) => localStorage.setItem('controllerDb.testedBy', v.trim()));
const outcome = computed(() => {
  const tested = { ...testedHere(props.sys), ...(by.value.trim() && { by: by.value.trim().slice(0, 200) }) };
  return at.value && { tested, ...applyRecording(props.layout.channels, recorder, tested, ownerSource('recorded move by move')) };
});
const changes = computed(() => outcome.value.results.filter((r) => r.change !== 'same'));
const same = computed(() => outcome.value.results.filter((r) => r.change === 'same'));
const skipped = computed(() => (at.value ? props.inputs.filter((i) => !recorder.done.has(i.id)) : []));
const change = (r: typeof changes.value[number]) => (r.change === 'moved' ? rx.moved(channelName(r.was!.channel), channelName(r.now.channel))
  : r.change === 'turned' ? rx.turned(channelName(r.now.channel)) : rx.new(channelName(r.now.channel)));
function save() {
  const { channels, tested } = outcome.value;
  const all = channels.every((c) => c.status === 'tested' || c.status === 'shipped');
  emit('save', { ...props.layout, channels, ...(all && props.layout.status !== 'shipped' && { status: 'tested' as const, tested }) });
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
          <template v-if="recorder.channel !== null">
            <code>{{ channelName(recorder.channel) }}</code> {{ (live[recorder.channel] ?? 0).toFixed(2) }}
            <span class="meter"><i :style="meter(live[recorder.channel] ?? 0, recorder.channel >= pad.axes)" /></span>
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
          <button type="button" :title="rx.captureTip" @click="emit('capture')">{{ rx.capture }}</button>
        </div>
      </div>
    </div>

    <div class="record-list" :aria-label="rx.list">
      <button v-for="(i, n) in inputs" :key="i.id" type="button" class="sm" :disabled="step === 'ready'" :title="rx.goTo(i.label)"
        :class="{ on: step === 'moves' && n === at.input, done: isDone(i.id) }" @click="go(n)">{{ isDone(i.id) ? '✓ ' : '' }}{{ i.label }}</button>
    </div>
  </section>
</template>
