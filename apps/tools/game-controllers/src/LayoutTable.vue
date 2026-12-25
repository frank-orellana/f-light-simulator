<script setup lang="ts">
// A layout as a table (docs/CONTROLLER_LAYOUTS.md, "The app"): the controller's inputs, what each is
// and does, then a column for each mapping, any browser first, with the channel each input arrives on.
// The first columns are the controller's own: changed once, for every mapping. A cell is one mapping's.
import { computed } from 'vue';
import type { BrowserMapping, ControllerDb, KnownInput } from '@f-light/core/controllers/db';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { anyBrowserMapping, canInherit, isAnyBrowser, layoutTable, resolvedChannels, sameAsAnyBrowser } from '@f-light/core/controllers/layouts';
import { isTrusted } from '@f-light/core/controllers/db';
import Live from '@web/ui/Live.vue';
import { t } from './i18n';
import ActionChip from './ActionChip.vue';
import AddAction from './AddAction.vue';
import MoreMenu from './MoreMenu.vue';
import StatusPill from './StatusPill.vue';
import { channelText, countsText, sourceText, whenText, type PickedAction } from './ui';

export type ColumnAction = 'for' | 'record' | 'capture' | 'copy' | 'any' | 'repeats' | 'export' | 'import' | 'remove';

const props = defineProps<{
  db: ControllerDb; layoutId: string; busy: boolean;
  /** The mapping on the drawing: the one this browser reads. */
  shown?: string;
  /** The mapping reads the connected controller in this very browser: it can be recorded into. */
  liveId?: string;
  lit: ReadonlySet<string>; selected?: string; hovered?: string;
  parts: ReadonlyMap<string, GamepadPart>;
  /** Suggestions from setups saved in the game, by input, for the mapping shown. */
  hints: ReadonlyMap<string, { channel: string; installs: number }>;
}>();
const emit = defineEmits<{
  input: [id: string];
  cell: [mappingId: string, inputId: string];
  hover: [id: string | undefined];
  action: [input: KnownInput, action: PickedAction];
  dropAction: [input: KnownInput, name: string];
  hint: [inputId: string];
  column: [what: ColumnAction, mapping: BrowserMapping];
  add: [];
}>();
const tr = t.controllerDb;
const ux = tr.ux;
const mx = ux.mapping;

const table = computed(() => layoutTable(props.db, props.layoutId));
const any = computed(() => anyBrowserMapping(props.db, props.layoutId));
const columns = computed(() => table.value.mappings.map((m) => {
  const reads = resolvedChannels(props.db, m);
  const mapped = new Set(reads.map((c) => c.input)).size;
  const guessed = m.channels.filter((c) => !isTrusted(c.status)).length;
  const isAny = isAnyBrowser(m.when);
  return {
    m, name: whenText(m.when), isAny, mapped, guessed, repeats: table.value.inputs.filter((i) => sameAsAnyBrowser(props.db, m, i.id)).length,
    // Its channels are numbered another way: the default means nothing there.
    apart: !isAny && !!any.value && any.value.id !== m.id && !canInherit(m.when, any.value.when),
  };
}));

interface Cell { m: BrowserMapping; column: string; text: string; kind: 'own' | 'default' | 'absent' | 'none'; tip: string; unsure: boolean }
const rows = computed(() => table.value.inputs.map((input, r) => ({
  input,
  cells: table.value.cells[r].map((cell, c): Cell => {
    const { m, name } = columns.value[c];
    const same = cell.source === 'own' && sameAsAnyBrowser(props.db, m, input.id);
    const kind = cell.source === 'any' || same ? 'default' : cell.source;
    const axes = m.when.axes ?? Infinity;
    const channels = [...cell.channels].sort((a, b) => a.channel - b.channel);
    const where = channels.map((f) => `${channelText(f, axes)} (${tr.status[f.status]})`).join('\n');
    return {
      m, column: name, kind, unsure: kind === 'own' && channels.some((f) => !isTrusted(f.status)),
      text: kind === 'own' ? channels.map((f) => channelText(f, axes)).join('; ') : kind === 'default' ? mx.default : kind === 'absent' ? mx.absent : tr.notMapped,
      tip: [name, where, same ? mx.sameTip : kind === 'default' ? mx.defaultTip : kind === 'absent' ? mx.absentTip : '',
        channels.length ? `${tr.sourcesTitle}\n${sourceText({ sources: channels.flatMap((f) => f.sources) })}` : tr.tips.map].filter(Boolean).join('\n\n'),
    };
  }),
})));
/** Springs back, stays where left, or not set: selfCentring for a stick, momentary otherwise. */
function letGoText(i: KnownInput) {
  const v = i.kind === 'stick' ? i.selfCentring : i.momentary;
  return v === undefined ? '' : v ? tr.springsBack : tr.staysPut;
}
const actionTip = (a: KnownInput['actions'][number]) => sourceText(a);
</script>

<template>
  <div class="inputs-table">
    <table>
      <thead><tr>
        <th :title="ux.colInputNameTip">{{ tr.input }}</th>
        <th :title="Object.values(tr.kindTips).join('\n')">{{ tr.kind }}</th>
        <th :title="tr.tips.addAction">{{ tr.actions }}</th>
        <th v-for="c in columns" :key="c.m.id" :class="['map-col', { shown: c.m.id === shown }]">
          <div class="col-top">
            <span class="col-name help" :title="[c.isAny ? mx.anyTip : c.apart ? mx.apartTip : mx.browserTip, c.m.notes].filter(Boolean).join('\n\n')">{{ c.name }}</span>
            <MoreMenu :label="mx.menu(c.name)">
              <button type="button" :disabled="busy" :title="mx.editForTip" @click="emit('column', 'for', c.m)">{{ mx.editFor }}</button>
              <template v-if="c.m.id === liveId">
                <button type="button" :disabled="busy" :title="ux.record.tip" @click="emit('column', 'record', c.m)">{{ mx.recordInto }}</button>
                <button type="button" :disabled="busy" :title="ux.record.captureTip" @click="emit('column', 'capture', c.m)">{{ ux.record.capture }}</button>
              </template>
              <button type="button" :disabled="busy" :title="tr.tips.copyMappings" @click="emit('column', 'copy', c.m)">{{ mx.copy }}</button>
              <button v-if="!c.isAny" type="button" :disabled="busy" :title="mx.makeAnyTip" @click="emit('column', 'any', c.m)">{{ mx.makeAny }}</button>
              <button v-if="c.repeats" type="button" :disabled="busy" :title="mx.dropRepeatsTip" @click="emit('column', 'repeats', c.m)">{{ mx.dropRepeats(c.repeats) }}</button>
              <hr>
              <button type="button" :title="tr.tips.exportFile" @click="emit('column', 'export', c.m)">{{ ux.exportFile }}</button>
              <button type="button" :disabled="busy" :title="tr.tips.importFile" @click="emit('column', 'import', c.m)">{{ ux.importFile }}</button>
              <hr>
              <button type="button" class="danger" :disabled="busy" :title="mx.removeTip" @click="emit('column', 'remove', c.m)">{{ mx.remove }}</button>
            </MoreMenu>
          </div>
          <div class="row">
            <StatusPill :status="c.m.status" :sources="c.m.sources" />
            <span v-if="c.m.id === liveId" class="pill live" :title="mx.liveTip">{{ ux.liveNow }}</span>
          </div>
          <div class="col-sub" :title="c.guessed ? ux.toConfirmTip : tr.tips.progress">{{ [countsText(c.m.when), ux.mappedOf(c.mapped, rows.length), c.guessed ? ux.toConfirm(c.guessed) : ''].filter(Boolean).join(' · ') }}</div>
        </th>
        <th class="map-add"><button type="button" class="sm" :disabled="busy" :title="mx.addTip" @click="emit('add')">＋ {{ mx.add }}</button></th>
      </tr></thead>
      <tbody>
        <!-- Each row on its own: lighting one up renders the rows, not the page. -->
        <Live v-for="{ input: i, cells } in rows" :key="i.id"><tr :id="`in-${i.id}`" :class="['click', { lit: lit.has(i.id), sel: selected === i.id, hover: hovered === i.id }]"
          @click="emit('input', i.id)" @mouseenter="emit('hover', i.id)" @mouseleave="emit('hover', undefined)">
          <td><button type="button" class="name" :title="tr.tips.editInput">{{ i.label }}</button> <StatusPill v-if="!isTrusted(i.status)" :status="i.status" :sources="i.sources" /><div v-if="i.where" class="sub">{{ i.where }}</div></td>
          <td><span :title="tr.kindTips[i.kind]">{{ tr.kinds[i.kind] }}<span v-if="i.positions"> · {{ i.positions }}</span></span>
            <div v-if="letGoText(i)" class="sub" :title="tr.tips.letGo">{{ letGoText(i) }}</div></td>
          <td>
            <div class="row" style="gap: 4px" @click.stop>
              <ActionChip v-for="a in i.actions" :key="a.name" :input="i" :action="a" :part="parts.get(i.id)" :title="actionTip(a)" @change="emit('action', i, $event)" @drop="emit('dropAction', i, a.name)" />
              <AddAction :input="i" :part="parts.get(i.id)" label="＋" @add="emit('action', i, $event)" />
            </div>
          </td>
          <td v-for="c in cells" :key="c.m.id" :class="['map-col', { shown: c.m.id === shown }]" :data-for="c.column" @click.stop>
            <button type="button" :class="['cell', c.kind]" :title="c.tip" @click="emit('cell', c.m.id, i.id)">{{ c.text }}<span v-if="c.unsure" class="unsure">{{ tr.notConfirmedPill }}</span></button>
            <span v-if="c.kind === 'none' && c.m.id === shown && hints.has(i.id)" class="suggest small" :title="ux.hintsHelp">
              {{ ux.hintHere(hints.get(i.id)!.channel, hints.get(i.id)!.installs) }}
              <button type="button" class="sm" :disabled="busy" :title="tr.tips.useHint" @click="emit('hint', i.id)">{{ ux.useHint }}</button>
            </span>
          </td>
          <td class="map-add" />
        </tr></Live>
      </tbody>
    </table>
  </div>
</template>
