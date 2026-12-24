<script setup lang="ts">
// The capture flow (docs/CONTROLLER_DB.md, "Capture"): move one input on the controller, see
// which raw channel moved and what it looks like, name it with the maker's name and pick its
// default action. Saving marks that input, its action and its channel as tested by the owner
// in this browser. The controller being captured does not move the page's focus meanwhile.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { INPUT_KINDS, slug, type ChannelFact, type ControllerDb, type KnownInput, type KnownLayout } from '@f-light/core/controllers/db';
import { ChannelWatch, type KindGuess } from '@f-light/core/controllers/capture';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { inputsOf } from '@f-light/core/controllers/match';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { AUX_NAMES, CONTROL_NAMES } from '@f-light/core/input';
import { t } from './i18n';
import type { LivePad } from './livePads';
import StatusPill from './StatusPill.vue';
import Live from '@web/ui/Live.vue';
import { usePadValues } from './padValues';
import { ownerSource, testedHere } from './records';
import { actionGroupName, actionName, actionOptions, actionText, actionValue, meter, pickedAction } from './ui';
import { gamepadParts } from '@f-light/core/controllers/gamepadParts';

const props = defineProps<{ db: ControllerDb; layout: KnownLayout; pad: LivePad; sys: SystemInfo; busy: boolean }>();
const values = usePadValues();
const emit = defineEmits<{ pause: [on: boolean]; saveMany: [list: [RecordKind, AnyRecord][]]; done: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
/** How long a moved input must stay still before it counts as done moving. */
const SETTLE_MS = 1200;
/** After saving, listen again once everything is back at rest, or after this long. */
const REST_MS = 3000;
let restSince = 0;

const connection = computed(() => props.db.connections.find((c) => c.id === props.layout.connectionId));
const model = computed(() => props.db.models.find((m) => m.id === connection.value?.modelId));
const inputs = computed(() => (model.value ? inputsOf(props.db, model.value.id) : []));
const channelName = (c: number) => (c >= props.pad.axes ? t.inputNames.button(c - props.pad.axes + 1) : t.inputNames.axis(c + 1));
const mapped = (c: number) => props.layout.channels.filter((x) => x.channel === c);
const inputLabel = (id: string) => inputs.value.find((i) => i.id === id)?.label ?? id;

// Who tested, as the owner names himself; kept in this browser.
const by = ref(localStorage.getItem('controllerDb.testedBy') ?? '');
watch(by, (v) => localStorage.setItem('controllerDb.testedBy', v.trim()));

type Phase = 'listen' | 'found' | 'rest';
const phase = ref<Phase>('listen');
const watcher = new ChannelWatch(props.pad.axes);
const skipped = reactive(new Set<number>());
const found = ref<{ channel: number; guess: KindGuess } | null>(null);
let firstMove = 0;
let lastChange = 0;
let lastMoved = '';
const captured = ref<string[]>([]);

const live = computed(() => values.value.get(props.pad.index) ?? []);
function listen() {
  watcher.reset();
  found.value = null;
  firstMove = lastChange = 0;
  lastMoved = '';
  phase.value = 'listen';
}
watch(live, (v) => {
  if (!v.length) return;
  if (phase.value === 'rest') {
    // Back where it started, or left in a new place (a switch) for a while: listen again.
    if (watcher.atRest(v) || performance.now() - restSince > REST_MS) listen();
    return;
  }
  if (phase.value !== 'listen') return;
  watcher.update(v);
  const moved = watcher.moved().filter((c) => !skipped.has(c));
  const now = performance.now();
  const key = moved.join(',') + moved.map((c) => watcher.guess(c, v[c])?.kind).join();
  if (!moved.length) return;
  if (!firstMove) firstMove = now;
  if (key !== lastMoved) { lastMoved = key; lastChange = now; }
  // Done moving: nothing new for a while. A button counts at once.
  const channel = moved[0];
  if (channel >= props.pad.axes || now - lastChange > SETTLE_MS) {
    const guess = watcher.guess(channel, v[channel]);
    if (guess) { found.value = { channel, guess }; phase.value = 'found'; prefill(); }
  }
});

onMounted(() => emit('pause', true));
onBeforeUnmount(() => emit('pause', false));

// The form for what moved.
const form = reactive({
  input: '' as string, label: '', kind: 'button' as KnownInput['kind'], positions: 2, stick: '' as '' | 'left' | 'right', axis: '' as '' | 'x' | 'y',
  hat: '' as '' | 'x' | 'y', action: '', invert: false, letGo: '' as '' | 'back' | 'stays',
});
const letGoOf = (i: KnownInput | undefined): '' | 'back' | 'stays' => {
  const v = i && (i.kind === 'stick' ? i.selfCentring : i.momentary);
  return v === undefined ? '' : v ? 'back' : 'stays';
};
const parts = computed(() => (model.value ? gamepadParts(props.db, model.value.id) : new Map()));
const firstAction = (i: KnownInput | undefined) => (i?.actions[0] ? actionValue(i, i.actions[0], parts.value.get(i.id)) : '');
function prefill() {
  const f = found.value!;
  const already = mapped(f.channel)[0];
  const known = already ? inputs.value.find((i) => i.id === already.input) : undefined;
  Object.assign(form, {
    input: known?.id ?? '', label: known?.label ?? '', kind: known?.kind ?? f.guess.kind, positions: known?.positions ?? f.guess.positions ?? 2,
    stick: known?.stick ?? '', axis: known?.axis ?? '', hat: already?.hat ?? '', action: firstAction(known), invert: already?.sign === -1,
    letGo: letGoOf(known) || (f.guess.selfCentring === undefined ? '' : f.guess.selfCentring ? 'back' : 'stays'),
  });
}
watch(() => form.input, (id) => {
  const i = inputs.value.find((x) => x.id === id);
  if (!i) return;
  Object.assign(form, { label: i.label, kind: i.kind, positions: i.positions ?? form.positions, stick: i.stick ?? '', axis: i.axis ?? '',
    action: firstAction(i) || form.action, letGo: letGoOf(i) || form.letGo });
});

function save() {
  const f = found.value;
  const m = model.value;
  if (!f || !m) return;
  const tested = { ...testedHere(props.sys), ...(by.value.trim() && { by: by.value.trim().slice(0, 200) }) };
  const source = ownerSource(`captured: ${channelName(f.channel)}`);
  const existing = inputs.value.find((i) => i.id === form.input);
  const label = (form.label.trim() || existing?.label || channelName(f.channel)).slice(0, 200);
  let id = existing?.id ?? `${m.id}/${slug(label)}`;
  while (!existing && inputs.value.some((i) => i.id === id)) id += '-2';
  // An action's way only where the input is a button now (its kind may have changed since it was picked).
  const chosen = form.action ? pickedAction(form.action) : undefined;
  if (chosen?.way && !['button', 'trigger'].includes(form.kind)) delete chosen.way;
  const action = chosen
    ? [{ ...chosen, status: 'tested' as const, tested, sources: [source] }] : [];
  const input: KnownInput = {
    ...(existing ?? { id, modelId: m.id, order: inputs.value.length + 1, actions: [], editedBy: 'owner' as const, updatedAt: 0, sources: [] }),
    label, kind: form.kind, status: 'tested', tested, sources: [...(existing?.sources ?? []), source].slice(-20),
    positions: form.kind === 'switch' ? form.positions : undefined,
    stick: form.kind === 'stick' && form.stick ? form.stick : undefined,
    axis: form.kind === 'stick' && form.axis ? form.axis : undefined,
    selfCentring: form.kind === 'stick' ? (form.letGo ? form.letGo === 'back' : f.guess.selfCentring ?? existing?.selfCentring) : undefined,
    momentary: form.kind !== 'stick' && form.letGo ? form.letGo === 'back' : form.kind !== 'stick' ? existing?.momentary : undefined,
    actions: [...action, ...(existing?.actions ?? []).filter((a) => a.name !== chosen?.name)],
  };
  const hat = form.kind === 'hat' && form.hat ? form.hat : undefined;
  const channel: ChannelFact = {
    input: id, channel: f.channel, ...(hat && { hat }), ...(form.invert && { sign: -1 as const }), rest: Math.round(f.guess.rest * 1000) / 1000,
    status: 'tested', tested, sources: [source],
  };
  const channels = props.layout.channels.filter((c) => c.channel !== f.channel && !(c.input === id && c.hat === hat));
  const layout: KnownLayout = {
    ...props.layout, channels: [...channels, channel],
    ...(props.layout.status !== 'shipped' && { status: 'tested', tested }),
  };
  emit('saveMany', [['input', input], ['layout', layout]]);
  captured.value = [`${channelName(f.channel)} → ${label}${chosen ? ` (${actionText(form, chosen)})` : ''}`, ...captured.value];
  found.value = null;
  phase.value = 'rest';
  restSince = performance.now();
}
function skip() {
  if (found.value) skipped.add(found.value.channel);
  found.value = null;
  phase.value = 'rest';
  restSince = performance.now();
}
const kindHint = computed(() => found.value && tr.looksLike(tr.kinds[found.value.guess.kind], found.value.guess.positions ?? 0));
</script>

<template>
  <div class="capture">
    <header class="page-head">
      <div>
        <h1>{{ tr.captureTitle(model?.name ?? '?', connection ? tr.connectionKinds[connection.kind] : '?') }}</h1>
        <p class="lede">{{ tr.captureHelp }}</p>
      </div>
      <div class="row">
        <label class="field" :title="tr.tips.testedBy">{{ tr.testedBy }} <input v-model="by" maxlength="200" :placeholder="tr.testedByExample"></label>
        <button type="button" class="primary" :title="tr.tips.done" @click="emit('done')">✓ {{ tr.done }}</button>
      </div>
    </header>

    <div class="workspace">
      <div class="side">
        <section class="panel">
          <div class="panel-head"><h3>{{ ux.liveTitle }}</h3><span class="small muted">{{ ux.captureLegend }}</span></div>
          <div class="panel-body">
            <div class="channels-grid" aria-hidden="true"><Live>
              <div v-for="(v, c) in live" :key="c" :class="['chan', { moved: found?.channel === c, skipped: skipped.has(c), known: mapped(c).length }]">
                <span class="top"><span>{{ channelName(c) }}</span><span class="v">{{ v.toFixed(2) }}</span></span>
                <span :class="['who', { none: !mapped(c).length }]">{{ mapped(c).length ? mapped(c).map((x) => inputLabel(x.input)).join(', ') : ux.unmappedShort }}</span>
                <span class="meter"><i :style="meter(v, c >= pad.axes)" /></span>
              </div>
            </Live></div>
          </div>
        </section>
      </div>

      <div class="main">
        <div v-if="phase === 'listen'" class="capture-state" role="status"><span class="dot" /><span class="grow">{{ tr.moveOne }}</span></div>
        <div v-else-if="phase === 'rest'" class="capture-state rest" role="status">
          <span class="dot" /><span class="grow">{{ tr.letGo }}</span>
          <button type="button" class="primary" :title="tr.tips.next" @click="listen">{{ tr.next }} →</button>
        </div>

        <section v-if="phase === 'found' && found" class="panel">
          <div class="panel-head">
            <h3>{{ ux.heardChannel(channelName(found.channel)) }}</h3>
            <span class="pill plain" :title="tr.tips.kind">{{ kindHint }}</span>
          </div>
          <div class="panel-body">
            <p v-if="mapped(found.channel).length" class="callout warn small">{{ tr.wasMapped(mapped(found.channel).map((x) => inputLabel(x.input)).join(', ')) }}</p>
            <div class="fields">
              <label class="field" :title="tr.tips.whichInput">{{ tr.whichInput }}
                <select v-model="form.input">
                  <option value="">{{ tr.newInputOption }}</option>
                  <option v-for="i in inputs" :key="i.id" :value="i.id">{{ i.label }}</option>
                </select>
              </label>
              <label v-if="!form.input" class="field">{{ tr.input }} <input v-model="form.label" maxlength="200" :placeholder="tr.newInputExample"></label>
              <label class="field" :title="tr.kindTips[form.kind]">{{ tr.kind }} <select v-model="form.kind"><option v-for="k in INPUT_KINDS" :key="k" :value="k" :title="tr.kindTips[k]">{{ tr.kinds[k] }}</option></select></label>
              <label class="field" :title="tr.tips.letGo">{{ tr.whenLetGo }} <select v-model="form.letGo"><option value="">{{ tr.notSet }}</option><option value="back">{{ tr.springsBack }}</option><option value="stays">{{ tr.staysPut }}</option></select></label>
              <p class="callout small full">{{ tr.kindTips[form.kind] }}</p>
              <label v-if="form.kind === 'switch'" class="field" :title="tr.tips.positions">{{ tr.positions }} <input v-model.number="form.positions" type="number" min="2" max="6"></label>
              <template v-if="form.kind === 'stick'">
                <label class="field" :title="tr.tips.stick">{{ tr.stickSide }} <select v-model="form.stick"><option value="" /><option value="left">{{ tr.left }}</option><option value="right">{{ tr.right }}</option></select></label>
                <label class="field" :title="tr.tips.stick">{{ tr.stickAxis }} <select v-model="form.axis"><option value="" /><option value="x">x</option><option value="y">y</option></select></label>
              </template>
              <label v-if="form.kind === 'hat'" class="field" :title="tr.tips.hatWay">{{ tr.hatWay }} <select v-model="form.hat"><option value="" /><option value="x">x</option><option value="y">y</option></select></label>
              <label class="field" :title="tr.tips.defaultAction">{{ tr.defaultAction }}
                <select v-model="form.action"><option value="">{{ tr.noAction }}</option><optgroup v-for="g in actionOptions(form)" :key="g.key" :label="actionGroupName(g.key)"><option v-for="o in g.options" :key="o.value" :value="o.value">{{ o.text }}</option></optgroup></select>
              </label>
              <label class="check" :title="tr.tips.invert"><input v-model="form.invert" type="checkbox"> {{ tr.invert }}</label>
            </div>
            <div class="spread" style="margin-top: 14px">
              <div class="row">
                <button type="button" class="ghost" :title="tr.tips.skip" @click="skip">{{ tr.skipChannel }}</button>
                <button type="button" class="ghost" :title="tr.tips.again" @click="listen">↺ {{ tr.again }}</button>
              </div>
              <button type="button" class="primary" :disabled="busy || (!form.input && !form.label.trim())" :title="tr.tips.saveTested" @click="save">{{ tr.saveTested }}</button>
            </div>
          </div>
        </section>

        <section v-if="captured.length" class="panel">
          <div class="panel-head"><h3>{{ tr.capturedNow(captured.length) }}</h3></div>
          <div class="panel-body"><ul class="channel-list"><li v-for="(c, i) in captured" :key="i">✓ {{ c }}</li></ul></div>
        </section>
        <details class="panel">
          <summary class="panel-head"><h3>{{ tr.layoutChannels(layout.channels.length) }}</h3></summary>
          <div class="panel-body">
            <ul class="channel-list">
              <li v-for="c in [...layout.channels].sort((a, b) => a.channel - b.channel)" :key="`${c.channel}-${c.input}-${c.hat}`">
                <code>{{ channelName(c.channel) }}</code> → {{ inputLabel(c.input) }} <StatusPill :status="c.status" :sources="c.sources" />
              </li>
            </ul>
          </div>
        </details>
      </div>
    </div>
  </div>
</template>
