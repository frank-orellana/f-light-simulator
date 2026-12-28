<script setup lang="ts">
// Questions only someone with the controller can answer (core data/controllers/questions.json), and the answers given.
import { reactive } from 'vue';
import type { CheckAnswer, QuestionState } from '@f-light/core/controllers/checks';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { i18n, t } from './i18n';
import { testedByMe } from './records';
import { layoutName } from './ui';

const props = defineProps<{ list: QuestionState[]; sys: SystemInfo; busy: boolean }>();
const emit = defineEmits<{ put: [answer: CheckAnswer]; drop: [id: string] }>();
const cx = t.controllerDb.checks;
const notes = reactive<Record<string, string>>({});
const about = (q: QuestionState) => [q.model.name, q.layout && layoutName(q.layout), q.input?.label].filter(Boolean).join(' · ');
const text = (q: QuestionState) => q.question[i18n.realCurrentLang === 'es' ? 'es' : 'en'];
const said = (a: CheckAnswer) => ({ right: cx.right, wrong: cx.wrong, note: cx.note })[a.answer];
function answer(q: QuestionState, given: CheckAnswer['answer']) {
  const note = notes[q.question.id]?.trim();
  emit('put', { id: q.question.id, answer: given, ...(note && { note }), tested: testedByMe(props.sys), updatedAt: 0 });
}
</script>

<template>
  <div class="stack">
    <div v-for="q in list" :key="q.question.id" class="card">
      <div class="small muted">{{ about(q) }}</div>
      <p>{{ text(q) }}</p>
      <template v-if="q.answer">
        <p class="small"><span :class="['pill', { right: 'tested', wrong: 'unknown', note: 'plain' }[q.answer.answer]]" :title="q.answer.tested.at">{{ said(q.answer) }}</span> {{ q.answer.note }}</p>
        <div class="row foot"><button type="button" class="sm" :disabled="busy" :title="cx.undoTip" @click="emit('drop', q.question.id)">{{ cx.undo }}</button></div>
      </template>
      <template v-else>
        <input v-model="notes[q.question.id]" maxlength="1000" :placeholder="cx.notePlaceholder" :aria-label="cx.note">
        <div class="row foot">
          <button type="button" :disabled="busy" :title="cx.rightTip" @click="answer(q, 'right')">✓ {{ cx.right }}</button>
          <button type="button" :disabled="busy" :title="cx.wrongTip" @click="answer(q, 'wrong')">✕ {{ cx.wrong }}</button>
          <button v-if="notes[q.question.id]?.trim()" type="button" :disabled="busy" :title="cx.noteOnlyTip" @click="answer(q, 'note')">{{ cx.noteOnly }}</button>
        </div>
      </template>
    </div>
  </div>
</template>
