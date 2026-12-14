<script setup lang="ts">
// What the hand remotes sent in the last VR test in this browser (input/xrRecord.ts), next to
// the names the database expects on each channel. The owner checked them on the VR board;
// saving marks the channels that moved, and their inputs, tested in WebXR.
import { computed, ref } from 'vue';
import type { ControllerDb, KnownInput, KnownLayout } from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { bestLayout, channelNames } from '@f-light/core/controllers/match';
import { systemFromUserAgent } from '@f-light/core/controllers/system';
import { t } from '../../i18n';
import { clearXrSeen, lastXrSeen, type XrSeen } from '../../input/xrRecord';
import { ownerSource, testedHere } from './records';

const props = defineProps<{ db: ControllerDb; busy: boolean }>();
const emit = defineEmits<{ saveMany: [list: [RecordKind, AnyRecord][]] }>();
const tr = t.controllerDb;
const sys = systemFromUserAgent(navigator.userAgent, true);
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
</script>

<template>
  <section v-if="seen.length">
    <h2>{{ tr.vrSeenTitle }}</h2>
    <p class="muted">{{ tr.vrSeenHelp }}</p>
    <div v-for="r in rows" :key="r.s.key" class="card">
      <div><code>{{ r.s.key }}</code> · {{ r.s.at }}
        <span v-if="r.match">· {{ r.match.model.name }}</span><span v-else class="problem"> · {{ tr.unknown }}</span></div>
      <ul class="channels">
        <li v-for="c in r.channels" :key="c.i">
          <code>{{ c.label }}</code> {{ c.expected ?? '—' }} ·
          <span :class="c.moved ? 'notice' : 'muted'">{{ c.moved ? tr.vrMoved(c.min.toFixed(2), c.max.toFixed(2)) : tr.vrStill(c.rest.toFixed(2)) }}</span>
        </li>
      </ul>
      <button v-if="r.match" type="button" :disabled="busy || !r.channels.some((c) => c.moved)" @click="save(r)">{{ tr.vrSave }}</button>
    </div>
    <button type="button" @click="clear">{{ tr.vrClear }}</button>
  </section>
</template>
