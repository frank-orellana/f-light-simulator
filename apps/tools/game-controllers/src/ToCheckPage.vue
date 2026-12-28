<script setup lang="ts">
// What the owner still has to check (docs/CONTROLLER_DB.md, "To check"): on this browser and system
// first, what is connected on top; then what is done here, and the other systems.
import { computed, ref } from 'vue';
import {
  CHECK_SYSTEMS, checkLine, checkLines, hasController, questionStates, withChecked,
  type CheckKind, type CheckLine, type CheckRecord, type CheckSystemId, type OwnerChecks,
} from '@f-light/core/controllers/checks';
import type { ControllerDb } from '@f-light/core/controllers/db';
import { isNamed } from '@f-light/core/controllers/match';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { t } from './i18n';
import CheckLineView from './CheckLineView.vue';
import CheckQuestions from './CheckQuestions.vue';
import type { LivePad } from './livePads';
import Modal from './Modal.vue';
import { testedByMe } from './records';
import { layoutName, systemText, TYPE_ICON } from './ui';
import WhyNot from './WhyNot.vue';

const props = defineProps<{ db: ControllerDb; own: OwnerChecks | null; here: CheckSystemId | null; pads: LivePad[]; sys: SystemInfo; busy: boolean }>();
const emit = defineEmits<{
  /** Record this layout, which is connected now. */
  check: [modelId: string, layoutId: string];
  open: [modelId: string]; vr: [];
  put: [kind: CheckKind, record: CheckRecord]; drop: [kind: CheckKind, id: string];
}>();
const cx = t.controllerDb.checks;

const lines = computed(() => (props.own ? checkLines(props.db, props.own) : []));
const questions = computed(() => (props.own ? questionStates(props.db, props.own) : []));
const padOf = (l: CheckLine) => props.pads.find((p) => isNamed(l.layout, p));
/** This system's: what is connected is read with its own counts, which may fit another mapping. */
const hereLines = computed(() => lines.value.filter((l) => l.system === props.here)
  .map((l) => ({ line: checkLine(props.db, props.own!, l.layout, l.system, { pad: padOf(l), sys: props.here === 'quest' ? undefined : props.sys }) ?? l, pad: padOf(l) })));
const connected = computed(() => hereLines.value.filter((l) => l.pad && !l.line.done));
const rest = computed(() => hereLines.value.filter((l) => !l.pad && !l.line.done));
const done = computed(() => hereLines.value.filter((l) => l.line.done));
const isHere = (system?: CheckSystemId) => !system || system === props.here;
const asked = computed(() => questions.value.filter((q) => isHere(q.question.system) && !q.answer));
const answered = computed(() => questions.value.filter((q) => isHere(q.question.system) && q.answer));
const others = computed(() => CHECK_SYSTEMS.filter((s) => s.id !== props.here).map(({ id }) => {
  const of = lines.value.filter((l) => l.system === id).sort((a, b) => Number(a.done) - Number(b.done));
  const about = questions.value.filter((q) => q.question.system === id);
  const left = of.filter((l) => !l.done).length + about.filter((q) => !q.answer).length;
  return { id, lines: of, questions: about, left, done: of.length + about.length - left };
}).filter((s) => s.lines.length || s.questions.length));
const notHad = computed(() => (props.own ? props.db.models.filter((m) => !hasController(props.db, props.own!, m.id)).map((model) => ({
  model, questions: questionStates(props.db, { ...props.own!, owned: [{ id: model.id, have: true, updatedAt: 0 }] }).filter((q) => q.model.id === model.id && !q.answer).length,
})) : []));

const refusing = ref<CheckLine | null>(null);
const nameOf = (l: CheckLine) => `${l.model.name} (${layoutName(l.layout)})`;
function impossible(reason: string) {
  const l = refusing.value!;
  emit('put', 'check', { ...withChecked(props.own!, l.layout.id, l.system, []), impossible: { reason, tested: testedByMe(props.sys) } });
  refusing.value = null;
}
</script>

<template>
  <p v-if="!own" class="callout warn">{{ cx.oldServer }}</p>
  <div v-else class="to-check">
    <div class="page-head"><div>
      <h1>{{ here ? cx.title(cx.systems[here]) : cx.tab }}</h1>
      <p class="lede">{{ here ? cx.lede : cx.notListed(systemText(sys)) }}</p>
    </div></div>

    <section v-if="connected.length" class="section">
      <h2>{{ cx.connected }}</h2>
      <CheckLineView v-for="l in connected" :key="l.line.layout.id" :line="l.line" :busy="busy" ready
        @check="emit('check', l.line.model.id, l.line.layout.id)" @open="emit('open', l.line.model.id)" @cannot="refusing = l.line" @put="(c) => emit('put', 'check', c)" />
    </section>
    <section v-if="rest.length" class="section">
      <h2>{{ cx.rest }}</h2>
      <div class="grid wide">
        <CheckLineView v-for="l in rest" :key="l.line.layout.id" :line="l.line" :busy="busy" :how="here !== 'quest'" :vr="here === 'quest'"
          @check="emit('vr')" @open="emit('open', l.line.model.id)" @cannot="refusing = l.line" @put="(c) => emit('put', 'check', c)" />
      </div>
    </section>
    <p v-if="here && !connected.length && !rest.length && !asked.length" class="empty">✓ {{ cx.nothingLeft }}</p>

    <section v-if="asked.length" class="section">
      <h2>{{ cx.questions }}</h2>
      <p class="small muted">{{ cx.questionsLede }}</p>
      <CheckQuestions :list="asked" :sys="sys" :busy="busy" @put="(a) => emit('put', 'answer', a)" @drop="(id) => emit('drop', 'answer', id)" />
    </section>

    <section v-if="done.length || answered.length" class="section">
      <h2>{{ cx.done }}</h2>
      <div class="grid wide">
        <CheckLineView v-for="l in done" :key="l.line.layout.id" :line="l.line" :busy="busy" :ready="!!l.pad"
          @check="emit('check', l.line.model.id, l.line.layout.id)" @open="emit('open', l.line.model.id)" @put="(c) => emit('put', 'check', c)" />
      </div>
      <CheckQuestions v-if="answered.length" :list="answered" :sys="sys" :busy="busy" @drop="(id) => emit('drop', 'answer', id)" />
    </section>

    <section v-if="others.length" class="section">
      <h2>{{ cx.others }}</h2>
      <details v-for="s in others" :key="s.id" class="panel">
        <summary class="panel-head"><span class="grow sys-name">{{ cx.systems[s.id] }}</span><span class="small muted" :title="cx.countTip">{{ cx.counts(s.left, s.done) }}</span></summary>
        <div class="panel-body">
          <p class="small muted">{{ cx.openThere[s.id] }}</p>
          <div class="grid wide">
            <CheckLineView v-for="l in s.lines" :key="l.layout.id" :line="l" :busy="busy"
              @open="emit('open', l.model.id)" @cannot="refusing = l" @put="(c) => emit('put', 'check', c)" />
          </div>
          <CheckQuestions v-if="s.questions.length" :list="s.questions" :sys="sys" :busy="busy" @put="(a) => emit('put', 'answer', a)" @drop="(id) => emit('drop', 'answer', id)" />
        </div>
      </details>
    </section>

    <section v-if="notHad.length" class="section">
      <h2>{{ cx.notAsked }}</h2>
      <p class="small muted">{{ cx.notAskedHelp }}</p>
      <ul class="channel-list">
        <li v-for="m in notHad" :key="m.model.id"><span class="grow">{{ TYPE_ICON[m.model.type] }} {{ m.model.name }}<span v-if="m.questions" class="small muted"> · {{ cx.questionCount(m.questions) }}</span></span>
          <button type="button" class="sm" :disabled="busy" :title="cx.haveTip" @click="emit('put', 'owned', { id: m.model.id, have: true, updatedAt: 0 })">{{ cx.have }}</button></li>
      </ul>
    </section>

    <Modal v-if="refusing" :title="cx.cannotTitle(nameOf(refusing))" :subtitle="cx.systems[refusing.system]" @close="refusing = null">
      <WhyNot @done="impossible" @cancel="refusing = null" />
    </Modal>
  </div>
</template>
