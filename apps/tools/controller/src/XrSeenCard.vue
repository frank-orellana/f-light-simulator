<script setup lang="ts">
// The VR check and what the hand remotes sent in the last one in this browser (xrRecord.ts),
// next to the names the database expects on each channel. The owner checked them on the VR
// board; saving marks the channels that moved, and their inputs, tested in WebXR.
import { computed, onMounted, ref, watchEffect } from 'vue';
import type { ControllerDb, KnownInput, KnownLayout } from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { bestLayout, channelNames } from '@f-light/core/controllers/match';
import { systemFromUserAgent } from '@f-light/core/controllers/system';
import { t } from './i18n';
import { clearXrSeen, lastXrSeen, type XrSeen } from './xrRecord';
import { drawRemotesSheet } from '@web/render/xrRemotesDrawing';
import { remotesSheet } from './remotesSheet';
import { ownerSource, testedHere } from './records';

const props = defineProps<{ db: ControllerDb; busy: boolean }>();
const emit = defineEmits<{ saveMany: [list: [RecordKind, AnyRecord][]] }>();
const tr = t.controllerDb;
const sys = systemFromUserAgent(navigator.userAgent, true, navigator.maxTouchPoints);
const seen = ref<XrSeen[]>(lastXrSeen());

const rows = computed(() => seen.value.map((s) => {
  const match = bestLayout(props.db, { key: s.key, id: s.profiles.join(' '), standard: false, axes: s.axes, buttons: s.buttons }, sys);
  const names = match ? channelNames(props.db, match.layout) : new Map<number, string>();
  return {
    s, match, channels: s.channels.map((c, i) => ({
      i, label: i < s.axes ? t.inputNames.axis(i + 1) : t.inputNames.button(i - s.axes + 1),
      expected: names.get(i), moved: c.max - c.min > 0.4, ...c,
    })),
  };
}));

function save(r: (typeof rows.value)[number]) {
  const layout = r.match?.layout;
  if (!layout) return;
  const tested = { ...testedHere(sys), by: localStorage.getItem('controllerDb.testedBy') || 'owner' };
  const source = ownerSource('checked on the VR board');
  const moved = new Set(r.channels.filter((c) => c.moved).map((c) => c.i));
  const inputIds = new Set<string>();
  const channels = layout.channels.map((c) => {
    if (!moved.has(c.channel)) return c;
    inputIds.add(c.input);
    return { ...c, status: 'tested' as const, tested, rest: Math.round(r.s.channels[c.channel].rest * 1000) / 1000, sources: [...c.sources, source].slice(-20) };
  });
  const list: [RecordKind, AnyRecord][] = [['layout', {
    ...layout, channels, ...(layout.status !== 'shipped' && { status: 'tested' as const, tested }),
  } satisfies KnownLayout]];
  for (const i of props.db.inputs) {
    if (!inputIds.has(i.id) || i.status === 'shipped') continue;
    list.push(['input', { ...i, status: 'tested', tested, sources: [...i.sources, source].slice(-20) } satisfies KnownInput]);
  }
  emit('saveMany', list);
}
function clear() { clearXrSeen(); seen.value = []; }

/** What each part of the remotes does, drawn as the lesson card draws them (remotesSheet.ts). */
const sheet = computed(() => remotesSheet(props.db));
const sheetCanvas = ref<HTMLCanvasElement | null>(null);
const SHEET_W = 1200, SHEET_H = 840;
watchEffect(() => {
  const c = sheetCanvas.value;
  if (!c) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  c.width = SHEET_W * dpr;
  c.height = SHEET_H * dpr;
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, SHEET_W, SHEET_H);
  const none = new Set<never>();
  drawRemotesSheet(ctx, SHEET_W, SHEET_H, sheet.value.labels, { left: none, right: none }, sheet.value.titles);
});

const vrReady = ref(false);
const inVr = ref(false);
const vrProblem = ref('');
const canvas = ref<HTMLCanvasElement | null>(null);
onMounted(() => {
  navigator.xr?.isSessionSupported('immersive-vr').then((ok) => { vrReady.value = ok; }, () => {});
});
async function checkInVr() {
  if (!canvas.value || inVr.value) return;
  vrProblem.value = '';
  inVr.value = true;
  try {
    const { startVrCheck } = await import('./vrCheck'); // Babylon loads only for the check
    await startVrCheck(canvas.value, sheet.value, () => { inVr.value = false; seen.value = lastXrSeen(); });
  } catch (e) {
    inVr.value = false;
    vrProblem.value = `${tr.failed} ${String(e)}`;
  }
}
</script>

<template>
  <div>
    <header class="page-head">
      <div>
        <h1>{{ tr.vrSeenTitle }}</h1>
        <p class="lede">{{ vrReady ? tr.vrCheckHelp : tr.vrUnavailable }}</p>
      </div>
      <button v-if="vrReady" type="button" class="primary" :disabled="inVr" :title="tr.tips.vrCheck" @click="checkInVr">🥽 {{ tr.vrCheck }}</button>
    </header>
    <p v-if="vrProblem" class="callout bad">{{ vrProblem }}</p>
    <canvas ref="canvas" class="vr-canvas" />
    <section class="sheet">
      <h2>{{ tr.vrSheet.title }}</h2>
      <p class="muted small">{{ tr.vrSheet.help }}</p>
      <canvas ref="sheetCanvas" class="sheet-canvas" />
    </section>
    <div v-if="!seen.length" class="empty"><p>{{ tr.ux.vrNothingYet }}</p></div>
    <p v-else class="muted small" style="margin-bottom: 12px">{{ tr.vrSeenHelp }}</p>
    <div class="grid">
      <article v-for="r in rows" :key="r.s.key" class="card">
        <div class="spread">
          <span class="title">{{ r.match ? r.match.model.name : tr.unknown }}</span>
          <span :class="['pill', r.match ? 'exact' : 'unknown']">{{ r.match ? tr.ux.inDb : tr.ux.notInDb }}</span>
        </div>
        <div class="muted small"><code>{{ r.s.key }}</code> · {{ r.s.at }}</div>
        <ul class="channel-list">
          <li v-for="c in r.channels" :key="c.i">
            <code>{{ c.label }}</code><span class="grow">{{ c.expected ?? '—' }}</span>
            <span :class="['small', c.moved ? 'notice' : 'muted']">{{ c.moved ? tr.vrMoved(c.min.toFixed(2), c.max.toFixed(2)) : tr.vrStill(c.rest.toFixed(2)) }}</span>
          </li>
        </ul>
        <div v-if="r.match" class="foot row">
          <button type="button" class="sm primary" :disabled="busy || !r.channels.some((c) => c.moved)" :title="tr.tips.vrSave" @click="save(r)">{{ tr.vrSave }}</button>
        </div>
      </article>
    </div>
    <div v-if="seen.length" class="row" style="margin-top: 14px">
      <button type="button" class="ghost danger sm" :title="tr.tips.vrClear" @click="clear">{{ tr.vrClear }}</button>
    </div>
  </div>
</template>

<style scoped>
.sheet { margin: 0 0 18px; }
.sheet-canvas { width: 100%; max-width: 1200px; aspect-ratio: 1200 / 840; border-radius: 12px; display: block; }
.vr-canvas { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
</style>
