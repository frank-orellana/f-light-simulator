<script setup lang="ts">
// One controller, connected one way, on one system: what is left to check of it and why, or what was found.
import { computed } from 'vue';
import { withoutChecked, type CheckLine, type ControllerCheck, type InputState, type OpenReason } from '@f-light/core/controllers/checks';
import type { Tested } from '@f-light/core/controllers/db';
import { t } from './i18n';
import { layoutName, TYPE_ICON } from './ui';

const props = defineProps<{ line: CheckLine; busy: boolean; /** It is connected, and this is the browser to check it in. */ ready?: boolean; /** On this system, though not connected: how to connect it. */ how?: boolean; vr?: boolean }>();
const emit = defineEmits<{ check: []; open: []; cannot: []; put: [check: ControllerCheck] }>();
const cx = t.controllerDb.checks;

const names = (list: InputState[]) => list.map((i) => i.input.label).join(', ');
const WHY: OpenReason[] = ['wrong', 'changed', 'never', 'unmapped'];
const why = computed(() => WHY.map((reason) => ({ reason, list: props.line.open.filter((i) => i.open === reason) })).filter((w) => w.list.length));
const found = computed(() => {
  const of = (keep: (i: InputState) => boolean) => names(props.line.inputs.filter((i) => !i.open && keep(i)));
  const corrected = of((i) => !!i.checked?.was), unreported = of((i) => i.checked?.result === 'unreported');
  return [corrected && cx.corrected(corrected), unreported && cx.unreported(unreported)].filter(Boolean);
});
const skipped = computed(() => (props.line.check?.impossible ? [] : props.line.inputs.filter((i) => i.checked?.result === 'skipped')));
/** The latest test of it here. */
const last = computed(() => props.line.inputs.flatMap((i): Tested[] => [i.checked?.tested ?? i.tested].filter((x) => !!x)).sort((a, b) => b.at.localeCompare(a.at))[0]);
const undoSkip = (i: InputState) => { if (props.line.check) emit('put', withoutChecked(props.line.check, i.input.id)); };
function undoImpossible() {
  const { impossible: _, ...rest } = props.line.check!;
  emit('put', rest);
}
</script>

<template>
  <div :class="['card', 'check-line', { ready }]">
    <div class="row">
      <span class="type-icon">{{ TYPE_ICON[line.model.type] }}</span>
      <div class="grow" style="min-width: 0">
        <div class="title">{{ line.model.name }}</div>
        <div class="small muted">{{ layoutName(line.layout) }}<template v-if="last"> · {{ cx.checkedOn(last.browser, last.at) }}</template></div>
      </div>
      <span v-if="!line.done && line.inputs.length" class="pill guessed" :title="cx.leftTip">{{ cx.left(line.open.length, line.inputs.length) }}</span>
    </div>
    <p v-if="!line.inputs.length" class="small">{{ cx.noInputs }}</p>
    <p v-if="line.check?.impossible" class="small">{{ cx.notPossible }}: {{ line.check.impossible.reason }}</p>
    <ul v-if="why.length || found.length || skipped.length" class="check-why small">
      <li v-for="w in why" :key="w.reason"><strong>{{ cx.why[w.reason] }}:</strong> {{ names(w.list) }}</li>
      <li v-for="f in found" :key="f">{{ f }}</li>
      <li v-for="i in skipped" :key="i.input.id">{{ i.input.label }}: {{ i.checked!.note }}
        <button type="button" class="sm ghost" :disabled="busy" :title="cx.undoTip" @click="undoSkip(i)">{{ cx.undo }}</button></li>
    </ul>
    <p v-if="how && !line.done" class="small muted">{{ cx.connect[line.layout.kind] }}</p>
    <details v-if="how && !line.done && line.layout.notes"><summary :title="cx.aboutTip">{{ cx.about }}</summary><p class="small muted">{{ line.layout.notes }}</p></details>
    <div class="row foot">
      <button v-if="vr && !line.done" type="button" class="primary" :title="cx.checkVrTip" @click="emit('check')">{{ cx.checkVr }}</button>
      <button v-else-if="ready" type="button" :class="{ primary: !line.done }" :disabled="busy" :title="cx.checkTip" @click="emit('check')">● {{ cx.check }}</button>
      <button type="button" class="sm" :title="cx.openTip" @click="emit('open')">{{ cx.open }}</button>
      <button v-if="line.check?.impossible" type="button" class="sm" :disabled="busy" :title="cx.undoTip" @click="undoImpossible">{{ cx.undo }}</button>
      <button v-else-if="!line.done" type="button" class="sm" :disabled="busy" :title="cx.cannotTip" @click="emit('cannot')">{{ cx.cannot }}</button>
    </div>
  </div>
</template>
