<script setup lang="ts">
// "Report a bug": a small tab at the screen's left edge (or F9), over everything and in every screen, and its dialog: what
// happened, a picture of the screen to draw on, send (platform/bugReport.ts). An app of its own (main.ts), so it still
// works when the game's has failed.
import { computed, markRaw, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { bugAccount, bugAlert, bugKeys, bugKind, bugOpen, bugPicture, bugSeen, gatherMoment, openBugReport, recordsFlights, sendBugReport, type BugResult } from '../platform/bugReport';
import { addable, pictureFile } from '../platform/bugPictures';
import { bugDrafts, DRAFTS_MOST, keepDraft, readDrafts, type NoRoom } from '../platform/bugDrafts';
import type { Added, Along, Draft, DraftPicture, Moment } from '../platform/bugStore';
import { reportAsyncError } from '../platform/errors';
import { BUG_ADDED, BUG_LIMITS, pictureByDefault } from '@f-light/core/bugReport';
import { t } from '../i18n';
import BugDrafts from './BugDrafts.vue';
import BugPictures from './BugPictures.vue';
import { keepTab, vWindow } from './windows';

// The report being written. saved: it is one of the drafts. A new one's words stay until it is sent or a draft, over a
// reload too; the files added, while the page is open.
const WORDS = 'f-light:bug-draft';
const readWords = () => { try { return localStorage.getItem(WORDS) ?? ''; } catch { return ''; } };
const keepWords = (words: string) => { try { localStorage.setItem(WORDS, words); } catch { /* not allowed: only here */ } };
const saved = ref(false), text = ref(readWords()), added = ref<Added[]>([]), pictures = ref<DraftPicture[]>([]), at = ref(0);
/** The new report's files while a draft is open. */
let parked: Added[] = [];
/** The game as it was, once the report is kept: what is added later changes nothing of that. */
const moment = shallowRef<Moment>();
watch(text, (words) => { if (!saved.value) keepWords(words); });

const refused = ref('');
async function add(files: Iterable<File>) {
  refused.value = '';
  for (const file of files) {
    const it = await addable(file), size = added.value.reduce((sum, { blob }) => sum + blob.size, it?.blob.size ?? 0);
    if (it && added.value.length < BUG_ADDED.length && size <= BUG_LIMITS.added) added.value.push(it);
    else refused.value = file.name;
  }
}
function pick(e: Event) {
  const input = e.target as HTMLInputElement, files = [...input.files ?? []];
  input.value = ''; // the same file again, after it was taken out
  add(files).catch(() => { refused.value = files[0].name; });
}
function paste(e: ClipboardEvent) {
  const files = [...e.clipboardData?.files ?? []];
  if (!files.length) return;
  e.preventDefault();
  add(files).catch(() => { refused.value = files[0].name; });
}
const along = ref<Along>({ flight: true, log: true });
/** The player who ticked "Contact me"; somebody else signing in meanwhile finds it unticked. */
const contactFor = ref<string>();
const contact = computed({ get: () => !!contactFor.value && contactFor.value === bugAccount(), set: (on) => { contactFor.value = on ? bugAccount() : undefined; } });
/** sending: until the report is kept or gone; saving: until it is a draft. */
const sending = ref(false), saving = ref(false), problem = ref<NoRoom>();
const result = ref<BugResult>();
const copied = ref(false);
const words = useTemplateRef('words');

/** The dialog shows the drafts, not the report. */
const listing = ref(false);
/** The report waits while the player goes on to what the next picture is to show. */
const collecting = ref(false);
readDrafts().catch(reportAsyncError);

/** Small pictures' addresses, until the dialog closes. */
const urls = new Map<Blob, string>();
function urlOf(blob: Blob) {
  const url = urls.get(blob) ?? URL.createObjectURL(blob);
  urls.set(blob, url);
  return url;
}

// A phone's keyboard may cover the page, not shrink it, and on its side leaves little: the dialog keeps to what is in sight,
// and while that is low, what is being written has all of it and the rest comes after.
const LOW = 260; // px
const seen = ref<{ top: number; height: number }>(), writing = ref(false);
const low = computed(() => writing.value && (seen.value?.height ?? LOW) < LOW), dialog = useTemplateRef('dialog');
function look() {
  const v = window.visualViewport;
  seen.value = v ? { top: v.offsetTop, height: v.height } : undefined;
}
/** As the keyboard comes or goes, the browser scrolls to the words as they lay before: back to the top once it has. */
function resized() {
  look();
  if (writing.value) requestAnimationFrame(() => requestAnimationFrame(() => { for (const it of [dialog.value, dialog.value?.parentElement]) it?.scrollTo(0, 0); }));
}
window.visualViewport?.addEventListener('scroll', look);
window.visualViewport?.addEventListener('resize', resized);
onBeforeUnmount(() => {
  window.visualViewport?.removeEventListener('scroll', look);
  window.visualViewport?.removeEventListener('resize', resized);
});

/** Which report this is: what comes late for another is not put here. */
let current = 0;
/** The report that the picture on its way is for. */
let pictureFor = 0;
const taking = ref(false);
function show(draft?: Draft) {
  current++;
  if (!saved.value) parked = added.value;
  saved.value = !!draft;
  text.value = draft?.text ?? readWords();
  added.value = draft ? [...draft.added] : parked;
  pictures.value = draft ? draft.pictures.map((p) => ({ ...p, lines: [...p.lines] })) : [];
  along.value = draft ? { ...draft.along } : { flight: true, log: true };
  contactFor.value = draft?.contactFor;
  moment.value = draft && markRaw(draft.moment);
  at.value = 0;
  taking.value = false;
  problem.value = result.value = undefined;
  copied.value = listing.value = false;
  refused.value = '';
}
watch(bugOpen, async (open) => {
  if (!open) {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    return;
  }
  look();
  if (!collecting.value) show();
  collecting.value = false;
  pictureFor = current;
  taking.value = bugPicture.value === undefined;
  readDrafts().catch(reportAsyncError);
  await nextTick();
  words.value?.focus();
});
watch(bugPicture, async (picture) => {
  const mine = pictureFor;
  if (!taking.value || !picture || picture === 'none') {
    if (picture !== undefined && mine === current) taking.value = false;
    return;
  }
  const blob = await pictureFile(picture).catch(() => undefined);
  if (mine !== current || !taking.value) return;
  taking.value = false;
  if (!blob) { bugPicture.value = null; return; }
  pictures.value.push({ blob, at: Date.now(), lines: [], send: pictures.value.length > 0 || pictureByDefault(bugKind.value) });
  at.value = pictures.value.length - 1;
});

/** The report as it is kept: plain copies, as Vue's reactive ones cannot be stored. */
async function draft(): Promise<Draft> {
  const now = moment.value ??= markRaw(await gatherMoment());
  return {
    id: now.report.id, text: text.value, moment: now, along: { ...along.value }, contactFor: contact.value ? contactFor.value : undefined,
    pictures: pictures.value.map(({ blob, at: taken, lines, send }) => ({ blob, at: taken, send, lines: lines.map((line) => line.map(([x, y]) => [x, y])) })),
    added: added.value.map(({ name, blob }) => ({ name, blob })),
  };
}
/** The new report is no longer one: the next begins empty. */
function forgetNew() {
  keepWords('');
  parked = [];
}
async function save(): Promise<boolean> {
  if (saving.value || sending.value) return false;
  saving.value = true;
  try {
    problem.value = await keepDraft(await draft());
    if (problem.value) return false;
    if (!saved.value) forgetNew();
    return saved.value = true;
  } finally { saving.value = false; }
}
async function saveAndClose() {
  if (await save()) bugOpen.value = false;
}
/** The words of a new report stay for the next time; a draft keeps what was changed, unless it cannot. */
function close() {
  if (!saved.value || result.value || listing.value || problem.value) bugOpen.value = false;
  else if (!taking.value) saveAndClose().catch(reportAsyncError);
}
/** Kept meanwhile, as the page may go; where there is no room, it waits here. */
async function another() {
  await save();
  problem.value = undefined;
  collecting.value = true;
  bugOpen.value = false;
}

async function submit() {
  if (sending.value || saving.value || result.value || taking.value || listing.value) return;
  sending.value = true;
  const mine = current, wasSaved = saved.value;
  let waiting = true, it: Draft | undefined;
  const tell = (now: BugResult) => {
    if (waiting) sending.value = waiting = false;
    if (wasSaved) readDrafts().catch(reportAsyncError);
    else if (now.how !== 'failed') {
      if (mine === current || readWords() === it?.text) forgetNew();
      if (mine === current) [text.value, added.value] = ['', []];
    } else if (it) {
      if (mine === current || (!saved.value && !text.value)) [text.value, added.value] = [it.text, it.added];
      else if (!readWords()) {
        keepWords(it.text);
        parked = it.added;
      }
    }
    if (mine === current) result.value = now; // not over a report begun since
  };
  try {
    it = await draft();
    await sendBugReport(it, wasSaved, tell);
  } catch { tell({ id: '', how: 'failed' }); }
}
async function copyId() {
  try {
    await navigator.clipboard.writeText(result.value!.id);
    copied.value = true;
  } catch { /* the number is on the screen */ }
}

bugKeys.value = (e) => {
  keepTab(e);
  if (e.key === 'Escape') close();
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit().catch(reportAsyncError);
};
onBeforeUnmount(() => { bugKeys.value = undefined; });
const resultText = { sending: () => t.bug.onItsWay, sent: () => t.bug.sent, kept: () => t.bug.kept, failed: () => t.bug.failed };
</script>

<template>
  <div class="bug" data-bug-ui>
    <button v-if="!bugOpen" class="tab" data-covers :class="{ seen: bugSeen }" :aria-label="t.bug.report" :title="t.bug.tip" @click="openBugReport()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9a4 4 0 0 1 8 0M7 10h10v5a5 5 0 0 1-10 0zM12 10v10M7 13H3M17 13h4M7.5 17L4 20M16.5 17L20 20M7 10L4 7M17 10L20 7" /></svg>
      <span v-if="bugDrafts.length" class="count" aria-hidden="true">{{ bugDrafts.length }}</span>
    </button>
    <aside v-if="collecting && !bugOpen" class="alert next" role="status">
      <span>{{ t.bug.showIt }}</span>
      <button @click="openBugReport()">{{ t.bug.takeNow }} <kbd>F9</kbd></button>
      <button class="quiet" :aria-label="t.bug.backToReport" :title="t.bug.backToReport" @click="openBugReport('bug', false)">✕</button>
    </aside>
    <aside v-else-if="bugAlert && !bugOpen" class="alert" role="alert">
      <span>{{ t.bug.alerts[bugAlert] }}</span>
      <button @click="openBugReport(bugAlert)">{{ t.bug.report }}</button>
      <button class="quiet" :aria-label="t.bug.dismiss" @click="bugAlert = undefined">✕</button>
    </aside>

    <div v-if="bugOpen" class="veil" :class="{ low }" :style="seen && { top: `${seen.top}px`, height: `${seen.height}px`, '--seen': `${seen.height}px` }">
      <form ref="dialog" class="dlg" role="dialog" v-window aria-labelledby="bug-title" @submit.prevent="submit" @paste="paste">
        <div class="head">
          <h2 id="bug-title">{{ listing ? t.bug.drafts : t.bug.report }}</h2>
          <button v-if="bugDrafts.length && !listing && !saved && !result" type="button" class="list" @click="listing = true">{{ t.bug.drafts }} ({{ bugDrafts.length }})</button>
        </div>
        <BugDrafts v-if="listing" :url-of="urlOf" @open="show" @back="listing = false" />
        <template v-else-if="result">
          <p class="result" role="status">{{ resultText[result.how]() }}</p>
          <p v-if="result.how !== 'failed'" class="number">
            <b>{{ result.id }}</b>
            <button type="button" @click="copyId">{{ copied ? t.bug.copied : t.bug.copy }}</button>
          </p>
          <div class="acts">
            <button v-if="result.how === 'failed'" type="button" @click="result = undefined">{{ t.bug.again }}</button>
            <button type="button" class="main" @click="close">{{ t.bug.close }}</button>
          </div>
        </template>
        <template v-else>
          <div class="parts">
            <div class="say">
              <label for="bug-text">{{ t.bug.what[moment?.report.kind ?? bugKind] }}</label>
              <textarea id="bug-text" ref="words" v-model="text" :maxlength="BUG_LIMITS.description" :placeholder="t.bug.hint" @focus="writing = true" @blur="writing = false" />
              <ul v-if="added.length" class="added">
                <li v-for="(file, i) in added" :key="i"><span>{{ file.name }}</span><button type="button" :aria-label="t.bug.takeOut(file.name)" @click="added.splice(i, 1)">✕</button></li>
              </ul>
              <label v-if="added.length < BUG_ADDED.length" class="add">
                <input type="file" multiple accept="image/*,.json,.txt,.log,application/json,text/plain" @change="pick"> {{ t.bug.add }}
              </label>
              <p v-if="refused" class="refused" role="alert">{{ t.bug.refused(refused) }}</p>
            </div>
            <BugPictures v-model="pictures" v-model:at="at" :taking="taking" :failed="bugPicture === null && !pictures.length" :url-of="urlOf" @another="another().catch(reportAsyncError)" />
          </div>
          <div class="along">
            <span>{{ t.bug.goesWithIt }}</span>
            <label v-if="recordsFlights()"><input v-model="along.flight" type="checkbox"> {{ t.bug.withFlight }}</label>
            <label><input v-model="along.log" type="checkbox"> {{ t.bug.withLog }}</label>
            <label v-if="bugAccount()" class="contact"><input v-model="contact" type="checkbox"> {{ t.bug.contact }}</label>
          </div>
          <p v-if="problem" class="refused" role="alert">{{ t.bug.noRoom[problem](DRAFTS_MOST.count, DRAFTS_MOST.bytes / 1e6) }}</p>
          <div class="acts">
            <button v-if="!saved || problem" type="button" @click="close">{{ t.bug.cancel }}</button>
            <button type="button" :disabled="sending || saving || taking" @click="saveAndClose().catch(reportAsyncError)">{{ t.bug.saveDraft }}</button>
            <button class="main" :disabled="sending || saving || taking">{{ sending ? t.bug.sending : t.bug.send }}</button>
          </div>
        </template>
      </form>
    </div>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped src="./bugButtons.css"></style>
<style scoped>
.bug { color: #eef3f7; font: 15px/1.4 system-ui, sans-serif; }
textarea:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
/* Over the screens of the game, its failure notice (z-index 100) too. */
.tab {
  position: fixed; left: env(safe-area-inset-left); top: 50%; z-index: 110; transform: translateY(-50%); box-sizing: border-box;
  width: 24px; min-height: 40px; padding: 0; border-left: 0; border-radius: 0 8px 8px 0; background: rgb(13 20 28 / 0.6); opacity: 0.55;
}
.tab:hover, .tab:focus-visible, .tab.seen { opacity: 1; }
.tab::after { content: none; }
.tab::before { content: ''; position: absolute; inset: -4px -8px -4px 0; } /* a finger's width */
.tab svg { display: block; width: 18px; height: 18px; margin: auto; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
.tab.seen::after { content: ''; left: auto; transform: none; position: absolute; top: 3px; right: 3px; width: 7px; height: 7px; border-radius: 50%; background: #ff5a4f; }
.count { position: absolute; right: 2px; bottom: 1px; font-size: 10px; line-height: 1; font-weight: 700; }
.alert {
  position: fixed; left: calc(32px + env(safe-area-inset-left)); top: 50%; transform: translateY(-50%); z-index: 110; display: flex; align-items: center; gap: 8px;
  max-width: min(420px, calc(100vw - 48px)); box-sizing: border-box; padding: 8px 8px 8px 14px; border-radius: 10px; background: #0d141cf2; border: 1px solid #2c3d4e;
}
.alert span { flex: 1; }
kbd { font: inherit; opacity: 0.6; }
@media (any-pointer: coarse) { kbd { display: none; } }
.alert button { flex: none; }
.quiet { border-color: transparent; background: none; padding: 0 12px; }
.veil { position: fixed; inset: 0; box-sizing: border-box; z-index: 120; display: grid; place-items: center; padding: max(12px, env(safe-area-inset-top)) 12px 12px; background: #000a; overflow: auto; }
.dlg {
  box-sizing: border-box; width: min(760px, 100%); max-height: 100%; overflow: auto; display: flex; flex-direction: column; gap: 12px;
  --pad: 18px; padding: var(--pad); border-radius: 12px; background: #0f1822; border: 1px solid #2c3d4e;
}
h2, p { margin: 0; }
h2 { font-size: 19px; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.parts { display: grid; grid-template-columns: 1fr 1.3fr; gap: 14px; }
.parts > * { min-width: 0; } /* a long file name is cut, not the dialog made wider */
.say { display: flex; flex-direction: column; gap: 6px; }
textarea {
  flex: 1; min-height: 130px; box-sizing: border-box; width: 100%; padding: 10px; resize: vertical; font: inherit; color: inherit; background: #0a1017; border: 1px solid #2c3d4e; border-radius: 8px;
}
.add { align-self: flex-start; display: flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 0 14px; border: 1px dashed #4a6076; border-radius: 8px; cursor: pointer; }
.add input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.add:focus-within { outline: 3px solid #6fd0ff; outline-offset: 2px; }
.added { margin: 0; padding: 0; list-style: none; }
.added li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.added span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.added button { border-color: transparent; background: none; }
.refused { color: #ffb3a8; font-size: 13px; }
.along { color: #a9b8c6; font-size: 13px; }
.along { display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; }
.along span { flex: 1 1 100%; }
.along label { min-height: 44px; color: #eef3f7; font-size: 14px; }
.along .contact { flex: 1 1 100%; }
.contact input { flex: none; }
.along label { display: flex; align-items: center; gap: 6px; }
/* Always in sight, however far the dialog scrolls. */
.bug :deep(.acts) { position: sticky; bottom: calc(-1 * var(--pad)); margin: 0 calc(-1 * var(--pad)) calc(-1 * var(--pad)); padding: 10px var(--pad) var(--pad); background: inherit; display: flex; justify-content: flex-end; gap: 10px; }
.bug :deep(.main) { background: #1c6ea4; border-color: #3d9bd8; font-weight: 600; }
.number { display: flex; align-items: center; gap: 12px; }
.number b { font: 700 24px/1.2 ui-monospace, monospace; user-select: all; }
@media (orientation: portrait) and (max-width: 640px) {
  .alert { line-height: 1.25; }
  .next { left: 8px; right: 8px; top: calc(54px + env(safe-area-inset-top)); transform: none; max-width: none; } /* not over the aircraft it is to show */
  /* Above the start menu's Fly bar: in the middle it would cover the aircraft's name and setup. In flight the sticks are down there. */
  :global(body:has(.start) .bug > .alert) { left: 8px; right: 8px; top: auto; bottom: calc(64px + env(safe-area-inset-bottom)); transform: none; max-width: none; }
  /* With Resume beside New flight the bar is taller: measured from the bar itself where the browser can (Chrome 125, Safari 26). */
  @supports (bottom: anchor(--start-bar top)) {
    :global(body:has(.start) .bug > .alert) { bottom: calc(anchor(--start-bar top, 56px) + 8px); }
  }
  .alert button { padding: 0 12px; }
  .parts { grid-template-columns: 1fr; }
  textarea { min-height: 84px; }
  .acts button { padding: 0 12px; }
}
@media (orientation: landscape) and (max-height: 500px) {
  /* Between the quick buttons and the flight data, clear of the sticks. */
  .tab { top: max(50px, calc(42px + env(safe-area-inset-top))); transform: none; min-height: 27px; height: 27px; }
  .tab::before { inset: 0 -12px 0 0; }
  .alert { top: 50px; transform: none; }
  .dlg { --pad: 12px; gap: 8px; }
  textarea { min-height: 70px; }
}
/* A phone: no wider than the screens' own margin, so it covers none of their words. The same finger finds it. */
@media (orientation: portrait) and (max-width: 500px), (orientation: landscape) and (max-height: 500px) {
  .tab { width: 12px; border-radius: 0 6px 6px 0; }
  .tab svg { width: 11px; height: 11px; stroke-width: 2.4; }
  .tab::before { right: -19px; }
  .tab.seen::after { top: 2px; right: 2px; }
  .count { right: 1px; }
}
/* Written in over a keyboard: the words fill what it leaves. */
.low { --top: max(4px, env(safe-area-inset-top)); place-items: start center; padding: var(--top) 4px 4px; } /* Android shows its status bar with the keyboard */
.low .dlg { --pad: 8px; }
.low .head, .low label[for] { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.low .parts { grid-template-columns: 1fr; }
.low textarea { flex: none; height: calc(var(--seen) - var(--top) - 34px); min-height: 0; resize: none; }
.low .acts { position: static; }
</style>
