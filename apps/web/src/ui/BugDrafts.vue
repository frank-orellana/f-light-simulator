<script setup lang="ts">
// The bug reports kept as drafts (platform/bugDrafts.ts), in the dialog of BugReport.vue: to open, delete and send, one or all.
import { ref } from 'vue';
import { t } from '../i18n';
import { reportAsyncError } from '../platform/errors';
import { bugDrafts, deleteDraft, readDrafts } from '../platform/bugDrafts';
import { sendDrafts, type DraftsSent } from '../platform/bugReport';
import type { Draft } from '../platform/bugStore';

defineProps<{ urlOf: (blob: Blob) => string }>();
const emit = defineEmits<{ open: [draft: Draft]; back: [] }>();
/** Asked once more before it goes. */
const deleting = ref<string>(), sending = ref(false), went = ref<DraftsSent>();

async function send(drafts: readonly Draft[]) {
  if (sending.value) return;
  sending.value = true;
  went.value = undefined;
  try {
    went.value = await sendDrafts(drafts);
  } finally {
    sending.value = false;
    await readDrafts();
  }
}
function remove({ id }: Draft) {
  if (deleting.value !== id) { deleting.value = id; return; }
  deleting.value = undefined;
  deleteDraft(id).catch(reportAsyncError);
}
const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
</script>

<template>
  <p class="tip">{{ t.bug.draftsTip }}</p>
  <p v-if="sending || went" class="went" role="status">{{ went ? t.bug.draftsWent(went) : t.bug.sending }}</p>
  <ul v-if="bugDrafts.length" class="drafts">
    <li v-for="draft in bugDrafts" :key="draft.id">
      <img v-if="draft.pictures.length" :src="urlOf(draft.pictures[0].blob)" alt="">
      <div class="about">
        <b>{{ draft.text.trim().split('\n')[0] || t.bug.noWords }}</b>
        <span>{{ when(draft.moment.report.at) }} · {{ t.bug.pictures(draft.pictures.length) }} · {{ draft.id }}</span>
      </div>
      <div class="does">
        <button type="button" :disabled="sending" @click="emit('open', draft)">{{ t.bug.openDraft }}</button>
        <button type="button" :disabled="sending" :class="{ sure: deleting === draft.id }" @click="remove(draft)" @blur="deleting = undefined">{{ deleting === draft.id ? t.bug.reallyDelete : t.bug.deleteDraft }}</button>
        <button type="button" :disabled="sending" @click="send([draft]).catch(reportAsyncError)">{{ t.bug.send }}</button>
      </div>
    </li>
  </ul>
  <p v-else>{{ t.bug.noDrafts }}</p>
  <div class="acts">
    <button type="button" @click="emit('back')">{{ t.bug.again }}</button>
    <button v-if="bugDrafts.length > 1" type="button" class="main" :disabled="sending" @click="send(bugDrafts).catch(reportAsyncError)">{{ t.bug.sendAll(bugDrafts.length) }}</button>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped src="./bugButtons.css"></style>
<style scoped>
p { margin: 0; }
.tip { color: #a9b8c6; font-size: 13px; }
.went { font-weight: 600; }
.drafts { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px; border: 1px solid #2c3d4e; border-radius: 8px; }
img { width: 72px; height: 48px; object-fit: cover; border-radius: 6px; }
.about { flex: 1 1 180px; min-width: 0; display: flex; flex-direction: column; }
.about b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.about span { color: #a9b8c6; font-size: 13px; }
.does { display: flex; gap: 6px; }
.does button { padding: 0 12px; }
.sure { background: #7a2018; border-color: #ff5a4f; }
</style>
