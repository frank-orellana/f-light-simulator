<script setup lang="ts">
// Recording a controller (docs/CONTROLLER_DB.md, "Record"): it asks for each input, one move at a
// time, reads what the browser gives for it (core record.ts), and says what that changes in the
// mapping before anything is saved: the one for this browser, or for any. The controller does not move the page's focus meanwhile.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import type { BrowserMapping, ControllerDb, ControllerLayout, KnownInput } from '@f-light/core/controllers/db';
import { checkRecording } from '@f-light/core/controllers/checkRecording';
import { stickAxis } from '@f-light/core/controllers/db';
import { checkLine, type CheckedInput, type CheckSystemId, type OwnerChecks } from '@f-light/core/controllers/checks';
import { resolvedChannels } from '@f-light/core/controllers/layouts';
import { applyRecording, movesOf, Recorder } from '@f-light/core/controllers/record';
import type { SystemInfo } from '@f-light/core/controllers/system';
import Live from '@web/ui/Live.vue';
import { t } from './i18n';
import { movesFocus, type LivePad } from './livePads';
import { usePadValues } from './padValues';
import { ownerSource, testedByMe } from './records';
import { channelName as nameOf, inputName, meter, whenText } from './ui';
import WhyNot from './WhyNot.vue';

const props = defineProps<{
  db: ControllerDb; inputs: KnownInput[]; where: string; pad: LivePad; sys: SystemInfo; busy: boolean;
  /** The mappings it can go into, the likeliest first; one not made yet is, once it is saved. */
  into: BrowserMapping[];
  /** To check this layout here: only what is left of it, and what agrees changes no mapping. */
  check?: { own: OwnerChecks; layout: ControllerLayout; system: CheckSystemId };
}>();
const emit = defineEmits<{
  pause: [on: boolean, pad: number];
  /** The input asked for, to light it on the drawing. */
  asks: [id: string | undefined];
  /** sticks: those whose direction was learnt here. */
  save: [mapping: BrowserMapping, sticks: KnownInput[]];
  saveCheck: [list: CheckedInput[], mapping: BrowserMapping | null, sticks: KnownInput[]];
  /** An input the controller has and this list does not. */
  capture: [mapping: BrowserMapping];
  close: [];
}>();
const tr = t.controllerDb;
const rx = tr.ux.record;
const cx = tr.checks.record;
const values = usePadValues();
const live = computed(() => values.value.get(props.pad.index) ?? []);

const mappingId = ref(props.into[0].id);
const mapping = computed(() => props.into.find((m) => m.id === mappingId.value) ?? props.into[0]);
/** What it reads until now, with what comes from the mapping for any browser. */
const had = computed(() => resolvedChannels(props.db, mapping.value));
/** For a check: the inputs left, as the list says, unless all are asked for. */
const left = computed(() => {
  const c = props.check;
  const open = new Set(c ? checkLine(props.db, c.own, c.layout, c.system, { pad: props.pad, sys: props.sys })?.open.map((i) => i.input.id) : []);
  return props.inputs.filter((i) => open.has(i.id));
});
const onlyLeft = ref(left.value.length > 0);
/** Which way a stick moves, where it was said here. */
const ways = reactive(new Map<string, 'x' | 'y'>());
const asked = computed(() => (onlyLeft.value ? left.value : props.inputs).map((i) => (ways.has(i.id) ? { ...i, axis: ways.get(i.id) } : i)));
const newRecorder = () => new Recorder(asked.value, new Map(had.value.map((c) => [c.input, c.channel])));
let recorder = newRecorder();
/** release: waiting for the button that chose this to be let go; stuck: nothing noticed for a while, so the
 *  controller moves the focus and can choose; why: saying why an input can't be checked. */
const step = ref<'ready' | 'release' | 'moves' | 'stuck' | 'why' | 'review'>('ready');
/** Where the recorder is: replaced only when it moves on, so the page rests between. */
const at = shallowRef({ input: 0, move: 0 });
const input = computed(() => asked.value[at.value.input] as KnownInput | undefined);
const moves = computed(() => (input.value ? movesOf(input.value) : []));
function show() {
  at.value = { input: recorder.at, move: recorder.move };
  progress = performance.now();
  if (step.value === 'moves' && !recorder.input) step.value = 'review';
  emit('asks', step.value === 'moves' ? recorder.input?.id : undefined);
}
/** A gamepad that moves the focus chose this with a button: what it does now is read once that is let go. */
let next: (() => void) | null = null;
const byItself = computed(() => movesFocus(props.pad));
const isDown = () => live.value.some((v, i) => i >= props.pad.axes && v > 0.5);
function begin(go: () => void) {
  if (byItself.value && isDown()) { next = go; step.value = 'release'; } else { step.value = 'moves'; go(); show(); }
}
function start() { begin(() => { unreported.clear(); skippedWhy.clear(); recorder = newRecorder(); recorder.start(live.value); }); }
function forget() { const id = recorder.input?.id; if (id) { unreported.delete(id); skippedWhy.delete(id); } }
/** Asks for this one, then goes on from where it was: from the review, back to it. */
function go(i: number) {
  const then = step.value === 'review' ? asked.value.length : undefined;
  begin(() => { recorder.visit(i, live.value, then); forget(); });
}
const goTo = (id: string) => go(asked.value.findIndex((i) => i.id === id));
function back() { begin(() => { recorder.back(live.value); forget(); }); }
/** The stick asked for goes this way, whatever its record says. */
function turnTo(axis: 'x' | 'y') { const id = input.value!.id; begin(() => { ways.set(id, axis); recorder.turnTo(axis, live.value); }); }
const way = computed(() => (input.value?.kind === 'stick' ? stickAxis(input.value) ?? 'unknown' : null));
function skip() { begin(() => recorder.skip(live.value)); }
/** For a check: moved and nothing noticed, or can't be checked. */
const unreported = reactive(new Set<string>());
const skippedWhy = reactive(new Map<string, string>());
/** The sticks recorded whose own record did not say, or said otherwise, which way they go. */
const sticks = () => asked.value.filter((i) => i.kind === 'stick' && recorder.done.has(i.id) && props.inputs.find((x) => x.id === i.id)?.axis !== stickAxis(i)).map((i) => ({ ...i, axis: stickAxis(i) }));
function silent() { const id = input.value!.id; begin(() => { recorder.done.delete(id); unreported.add(id); recorder.skip(live.value); }); }
function cannot(reason: string) { const id = input.value!.id; begin(() => { recorder.done.delete(id); skippedWhy.set(id, reason); recorder.skip(live.value); }); }
/** When the recorder last went on, in ms. */
let progress = 0;
const AXES = ['x', 'y'] as const;
const STUCK_MS = 8000;
function finish() { step.value = 'review'; show(); }
watch(live, (v) => {
  if (step.value === 'release' && !isDown()) { const go = next!; next = null; step.value = 'moves'; go(); show(); return; }
  if (step.value !== 'moves' || !v.length) return;
  if (recorder.update(v, performance.now())) show();
  else if (props.check && byItself.value && performance.now() - progress > STUCK_MS) step.value = 'stuck';
});
// The controller moves the focus except while it is being read; then its next button is ready under it.
const box = ref<HTMLElement>();
const reads = computed(() => step.value === 'moves' || step.value === 'release');
watch(reads, (on) => emit('pause', on, props.pad.index));
const focusNext = () => nextTick(() => { if (byItself.value && !reads.value) box.value?.querySelector<HTMLElement>('.record-step .primary')?.focus(); });
watch(step, focusNext);
onMounted(focusNext);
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
const skipped = computed(() => (at.value ? asked.value.filter((i) => !recorder.done.has(i.id) && !unreported.has(i.id) && !skippedWhy.has(i.id)) : []));
/** For a check: what it found, against the mapping. */
const checked = computed(() => (at.value && props.check && step.value === 'review' ? checkRecording({
  db: props.db, ...props.check, pad: props.pad, sys: props.sys, into: mapping.value, recorder, unreported, skipped: skippedWhy,
  tested: outcome.value.tested, source: ownerSource('recorded move by move'),
}) : null));
const labels = (list: readonly KnownInput[]) => list.map(inputName).join(', ');
const whyText = computed(() => asked.value.filter((i) => skippedWhy.has(i.id)).map((i) => `${inputName(i)} (${skippedWhy.get(i.id)})`).join(', '));
const change = (r: typeof changes.value[number]) => (r.change === 'moved' ? rx.moved(channelName(r.was!.channel), channelName(r.now.channel))
  : r.change === 'turned' ? rx.turned(channelName(r.now.channel)) : r.change === 'other' ? rx.other(channelName(r.now.channel)) : rx.new(channelName(r.now.channel)));
function save() {
  const { channels, tested } = outcome.value;
  const m = mapping.value;
  const absent = m.absent?.filter((id) => !recorder.done.has(id)); // it was moved, so it is there
  const all = channels.every((c) => c.status === 'tested' || c.status === 'shipped');
  emit('save', { ...m, channels, absent: absent?.length ? absent : undefined, ...(all && m.status !== 'shipped' && { status: 'tested' as const, tested }) }, sticks());
}
</script>

<template>
  <section ref="box" class="record">
    <div class="spread">
      <div><h2>{{ check ? cx.title : rx.title }}</h2><p class="small muted">{{ where }}</p></div>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="emit('close')">{{ tr.cancel }}</button>
    </div>
    <div class="record-in">
      <div class="record-drawing"><slot name="drawing" /></div>

      <div v-if="step === 'ready'" class="record-step">
        <h3 class="ask">{{ rx.ready }}</h3>
        <ul>
          <li v-for="line in rx.readyList" :key="line">{{ line }}</li>
        </ul>
        <label v-if="check && left.length && left.length < inputs.length" class="check" :title="cx.onlyTip"><input v-model="onlyLeft" type="checkbox">{{ cx.only(left.length) }}</label>
        <template v-if="check" />
        <label v-else-if="into.length > 1" class="field" :title="rx.intoTip">{{ rx.into }}
          <select v-model="mappingId"><option v-for="m in into" :key="m.id" :value="m.id">{{ whenText(m.when) }}</option></select>
          <span class="hint">{{ rx.intoTip }}</span>
        </label>
        <p v-else class="small">{{ rx.into }} <strong>{{ whenText(mapping.when) }}</strong></p>
        <p class="small muted">{{ rx.nothingSaved }}</p>
        <div><button type="button" class="primary big" :disabled="!live.length" :title="rx.tip" @click="start">{{ rx.start }}</button></div>
      </div>

      <div v-else-if="step === 'release'" class="record-step" role="status"><h3 class="ask">{{ cx.letGo }}</h3></div>

      <div v-else-if="step === 'stuck' && input" class="record-step">
        <p class="small muted">{{ inputName(input) }}</p>
        <h3 class="ask">{{ cx.stuck }}</h3>
        <p class="small muted">{{ cx.stuckHelp }}</p>
        <div class="row">
          <button type="button" class="primary" :title="rx.againTip" @click="go(at.input)">{{ cx.tryAgain }}</button>
          <button type="button" :title="cx.silentTip" @click="silent">{{ cx.silent }}</button>
          <button type="button" :title="cx.skipTip" @click="skip">{{ rx.skip }}</button>
          <button type="button" :title="tr.checks.cannotTip" @click="step = 'why'">{{ tr.checks.cannot }}</button>
          <button type="button" :title="rx.finishTip" @click="finish">{{ rx.finish }}</button>
        </div>
      </div>

      <div v-else-if="step === 'why' && input" class="record-step">
        <h3 class="ask">{{ tr.checks.cannotTitle(inputName(input)) }}</h3>
        <WhyNot @done="cannot" @cancel="go(at.input)" />
      </div>

      <div v-else-if="step === 'moves' && input" class="record-step" role="status">
        <p class="small muted">{{ rx.count(at.input + 1, asked.length) }}</p>
        <div>
          <h3 class="ask">{{ inputName(input) }}</h3>
          <p v-if="input.where" class="small muted">{{ inputName(input) === input.label ? input.where : input.label }}</p>
        </div>
        <template v-if="way === 'unknown'">
          <p>{{ rx.whichWay }}</p>
          <div class="row"><button v-for="a in AXES" :key="a" type="button" class="primary" :title="rx.whichWayTip" @click="turnTo(a)">{{ rx.ways[a] }}</button></div>
        </template>
        <ol v-else class="record-moves">
          <li v-for="(m, i) in moves" :key="m" :class="{ on: i === at.move, done: i < at.move }">{{ rx.move(input.kind, m) }}</li>
        </ol>
        <p v-if="moves.length" class="small muted">{{ rx.hold }}</p>
        <Live><p class="record-live" aria-hidden="true">
          <template v-if="reading() !== null">
            <code>{{ channelName(reading()!) }}</code> {{ (live[reading()!] ?? 0).toFixed(2) }}
            <span class="meter"><i :style="meter(live[reading()!] ?? 0, reading()! >= pad.axes)" /></span>
          </template>
        </p></Live>
        <div v-if="way && way !== 'unknown'"><button type="button" class="sm ghost" :title="rx.whichWayTip" @click="turnTo(way === 'x' ? 'y' : 'x')">⇄ {{ rx.otherWay[way] }}</button></div>
        <div class="row">
          <button type="button" :disabled="!at.input && !at.move" :title="rx.backTip" @click="back">← {{ rx.back }}</button>
          <template v-if="check">
            <button type="button" :title="cx.silentTip" @click="silent">{{ cx.silent }}</button>
            <button type="button" :title="cx.skipTip" @click="skip">{{ rx.skip }}</button>
            <button type="button" :title="tr.checks.cannotTip" @click="step = 'why'">{{ tr.checks.cannot }}</button>
          </template>
          <button v-else type="button" :title="rx.skipTip" @click="skip">{{ rx.skip }}</button>
          <button v-if="doneCount || unreported.size || skippedWhy.size" type="button" :title="rx.finishTip" @click="finish">{{ rx.finish }}</button>
        </div>
      </div>

      <div v-else-if="checked" class="record-step">
        <h3 class="ask">{{ !checked.asIs.length ? rx.nothing : checked.changes.length + checked.missing.length ? cx.differs(checked.changes.length + checked.missing.length) : cx.allRight }}</h3>
        <ul v-if="checked.changes.length || checked.missing.length" class="record-changes">
          <li v-for="r in checked.changes" :key="r.input.id"><strong>{{ inputName(r.input) }}</strong><span>{{ change(r) }}</span>
            <button type="button" class="sm" :title="rx.againTip" @click="goTo(r.input.id)">{{ rx.again }}</button><p v-if="r.change === 'turned'" class="small">{{ rx.turnedHelp }}</p></li>
          <li v-for="i in checked.missing" :key="i.id"><strong>{{ inputName(i) }}</strong><span>{{ cx.missing }}</span></li>
        </ul>
        <p v-if="same.length" class="small muted">{{ rx.same(labels(asked.filter((i) => checked!.asIs.some((c) => c.input === i.id && c.result === 'right')))) }}</p>
        <p v-if="checked.wayUnknown.length" class="small muted">{{ tr.checks.wayUnknown(labels(checked.wayUnknown)) }}</p>
        <p v-if="whyText" class="small muted">{{ cx.skipped(whyText) }}</p>
        <p v-if="skipped.length" class="small muted">{{ cx.later(labels(skipped)) }}</p>
        <label v-if="checked.mapping && into.length > 1" class="field" :title="rx.intoTip">{{ rx.into }}
          <select v-model="mappingId"><option v-for="m in into" :key="m.id" :value="m.id">{{ whenText(m.when) }}</option></select>
          <span class="hint">{{ rx.intoTip }}</span>
        </label>
        <label class="field" :title="tr.tips.testedBy">{{ tr.testedBy }} <input v-model="by" maxlength="200" :placeholder="tr.testedByExample"></label>
        <div class="row">
          <button v-if="checked.mapping" type="button" class="primary big" :disabled="busy" :title="cx.correctTip" @click="emit('saveCheck', checked.corrected, checked.mapping, sticks())">{{ cx.correct }}</button>
          <button type="button" :class="{ 'primary big': !checked.mapping }" :disabled="busy || !checked.asIs.length" :title="checked.changes.length || checked.missing.length ? cx.justNoteTip : cx.saveTip"
            @click="emit('saveCheck', checked.asIs, null, sticks())">{{ checked.changes.length || checked.missing.length ? cx.justNote : cx.save }}</button>
        </div>
      </div>

      <div v-else class="record-step">
        <h3 class="ask">{{ !doneCount ? rx.nothing : changes.length ? rx.changes(changes.length) : rx.allSame }}</h3>
        <ul v-if="changes.length" class="record-changes">
          <li v-for="r in changes" :key="r.input.id"><strong>{{ inputName(r.input) }}</strong><span>{{ change(r) }}</span>
            <button type="button" class="sm" :title="rx.againTip" @click="goTo(r.input.id)">{{ rx.again }}</button><p v-if="r.change === 'turned'" class="small">{{ rx.turnedHelp }}</p></li>
        </ul>
        <p v-if="same.length" class="small muted">{{ rx.same(labels(same.map((r) => r.input))) }}</p>
        <p v-if="skipped.length" class="small muted">{{ rx.skipped(labels(skipped)) }}</p>
        <label class="field" :title="tr.tips.testedBy">{{ tr.testedBy }} <input v-model="by" maxlength="200" :placeholder="tr.testedByExample"></label>
        <div class="row">
          <button type="button" class="primary big" :disabled="busy || !doneCount" :title="rx.saveTip" @click="save">{{ rx.save }}</button>
          <button type="button" :title="rx.captureTip" @click="emit('capture', mapping)">{{ rx.capture }}</button>
        </div>
      </div>
    </div>

    <div class="record-list" :aria-label="rx.list">
      <button v-for="(i, n) in asked" :key="i.id" type="button" class="sm" :disabled="step === 'ready' || step === 'release'" :title="rx.goTo(inputName(i))"
        :class="{ on: step === 'moves' && n === at.input, done: isDone(i.id) }" @click="go(n)">{{ isDone(i.id) ? '✓ ' : '' }}{{ inputName(i) }}</button>
    </div>
  </section>
</template>
