<script setup lang="ts">
// "Report a bug": a small tab at the screen's left edge (or F9), over everything and in every screen, and its dialog: what
// happened, a picture of the screen to draw on, send (platform/bugReport.ts). An app of its own (main.ts), so it still
// works when the game's has failed.
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import { bugAccount, bugAlert, bugKeys, bugKind, bugOpen, bugPicture, bugSeen, addable, openBugReport, recordsFlights, sendBugReport, type Added, type Along, type BugResult } from '../platform/bugReport';
import { BUG_ADDED, BUG_LIMITS, pictureByDefault } from '@f-light/core/bugReport';
import { t } from '../i18n';

// What was typed stays until it is sent, over a reload too; the files added, while the page is open.
const DRAFT = 'f-light:bug-draft';
const readDraft = () => { try { return localStorage.getItem(DRAFT) ?? ''; } catch { return ''; } };
const text = ref(readDraft());
watch(text, (draft) => { try { localStorage.setItem(DRAFT, draft); } catch { /* not allowed: only here */ } });
const added = ref<Added[]>([]), refused = ref('');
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
const withPicture = ref(true);
const along = ref<Along>({ flight: true, log: true });
/** The player who ticked "Contact me"; somebody else signing in meanwhile finds it unticked. */
const contactFor = ref<string>();
const contact = computed({ get: () => !!contactFor.value && contactFor.value === bugAccount(), set: (on) => { contactFor.value = on ? bugAccount() : undefined; } });
const sending = ref(false);
const result = ref<BugResult>();
const copied = ref(false);
const words = useTemplateRef('words'), sheet = useTemplateRef('sheet');

// What the player draws on the picture: lines of points, in the picture's pixels.
const lines = ref<[number, number][][]>([]);
function redraw() {
  const picture = bugPicture.value, on = sheet.value?.getContext('2d');
  if (!picture || !on) return;
  on.drawImage(picture, 0, 0);
  Object.assign(on, { strokeStyle: '#ff3b30', lineWidth: Math.max(3, picture.width / 300), lineJoin: 'round', lineCap: 'round' });
  for (const [first, ...rest] of lines.value) {
    on.beginPath();
    on.moveTo(...first);
    for (const point of rest) on.lineTo(...point);
    on.stroke();
  }
}
watch([bugPicture, sheet], redraw, { flush: 'post' });
const point = (e: PointerEvent): [number, number] => {
  const { width, height } = sheet.value!, box = sheet.value!.getBoundingClientRect();
  return [(e.clientX - box.left) * width / box.width, (e.clientY - box.top) * height / box.height];
};
/** A finger draws only once asked to: else it scrolls. A mouse always draws. */
const pen = ref(false);
let drawing = false;
function startLine(e: PointerEvent) {
  if (e.pointerType !== 'mouse' && !pen.value) return;
  drawing = true;
  sheet.value!.setPointerCapture(e.pointerId);
  const at = point(e);
  lines.value.push([at, at]);
  redraw();
}
function goOn(e: PointerEvent) {
  if (!drawing) return;
  lines.value.at(-1)!.push(point(e));
  redraw();
}
function undo() {
  lines.value.pop();
  redraw();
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

/** Which opening of the dialog this is. */
let opened = 0;
watch(bugOpen, async (open) => {
  if (!open) return;
  opened++;
  look();
  result.value = undefined;
  copied.value = false;
  lines.value = [];
  pen.value = false;
  refused.value = '';
  withPicture.value = pictureByDefault(bugKind.value);
  along.value = { flight: true, log: true };
  contact.value = false;
  await nextTick();
  words.value?.focus();
});
/** What was typed stays for the next time, unless it was sent. */
const close = () => { bugOpen.value = false; };

function submit() {
  if (sending.value || result.value) return;
  sending.value = true;
  const said = text.value, files = added.value, mine = opened;
  let waiting = true;
  const tell = (now: BugResult) => {
    if (waiting) sending.value = waiting = false;
    if (now.how === 'failed') {
      text.value ||= said;
      if (!added.value.length) added.value = files;
    } else {
      if (text.value === said) text.value = '';
      if (added.value === files) added.value = [];
    }
    if (mine === opened) result.value = now; // not over a report begun since
  };
  sendBugReport(said, withPicture.value && bugPicture.value ? sheet.value ?? undefined : undefined, files, { ...along.value }, contact.value ? contactFor.value : undefined, tell).catch(() => { tell({ id: '', how: 'failed' }); });
}
async function copyId() {
  try {
    await navigator.clipboard.writeText(result.value!.id);
    copied.value = true;
  } catch { /* the number is on the screen */ }
}

bugKeys.value = (e) => {
  if (e.key === 'Escape') close();
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
};
onBeforeUnmount(() => { bugKeys.value = undefined; });
const resultText = { sending: () => t.bug.onItsWay, sent: () => t.bug.sent, kept: () => t.bug.kept, failed: () => t.bug.failed };
</script>

<template>
  <div class="bug" data-bug-ui>
    <button v-if="!bugOpen" class="tab" data-covers :class="{ seen: bugSeen }" :aria-label="t.bug.report" :title="t.bug.tip" @click="openBugReport()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9a4 4 0 0 1 8 0M7 10h10v5a5 5 0 0 1-10 0zM12 10v10M7 13H3M17 13h4M7.5 17L4 20M16.5 17L20 20M7 10L4 7M17 10L20 7" /></svg>
    </button>
    <aside v-if="bugAlert && !bugOpen" class="alert" role="alert">
      <span>{{ t.bug.alerts[bugAlert] }}</span>
      <button @click="openBugReport(bugAlert)">{{ t.bug.report }}</button>
      <button class="quiet" :aria-label="t.bug.dismiss" @click="bugAlert = undefined">✕</button>
    </aside>

    <div v-if="bugOpen" class="veil" :class="{ low }" :style="seen && { top: `${seen.top}px`, height: `${seen.height}px`, '--seen': `${seen.height}px` }">
      <form ref="dialog" class="dlg" role="dialog" aria-modal="true" aria-labelledby="bug-title" @submit.prevent="submit" @paste="paste">
        <h2 id="bug-title">{{ t.bug.report }}</h2>
        <template v-if="result">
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
              <label for="bug-text">{{ t.bug.what[bugKind] }}</label>
              <textarea id="bug-text" ref="words" v-model="text" :maxlength="BUG_LIMITS.description" :placeholder="t.bug.hint" @focus="writing = true" @blur="writing = false" />
              <ul v-if="added.length" class="added">
                <li v-for="(file, i) in added" :key="i"><span>{{ file.name }}</span><button type="button" :aria-label="t.bug.takeOut(file.name)" @click="added.splice(i, 1)">✕</button></li>
              </ul>
              <label v-if="added.length < BUG_ADDED.length" class="add">
                <input type="file" multiple accept="image/*,.json,.txt,.log,application/json,text/plain" @change="pick"> {{ t.bug.add }}
              </label>
              <p v-if="refused" class="refused" role="alert">{{ t.bug.refused(refused) }}</p>
            </div>
            <div class="picture">
              <p v-if="bugPicture === undefined">{{ t.bug.taking }}</p>
              <p v-else-if="bugPicture === null">{{ t.bug.noPicture }}</p>
              <template v-else>
                <canvas
                  ref="sheet" :class="{ out: !withPicture, pen }" :width="bugPicture.width" :height="bugPicture.height" :aria-label="t.bug.drawOn"
                  @pointerdown="startLine" @pointermove="goOn" @pointerup="drawing = false" @pointercancel="drawing = false"
                />
                <div class="under">
                  <label><input v-model="withPicture" type="checkbox"> {{ t.bug.withPicture }}</label>
                  <template v-if="withPicture">
                    <button v-if="lines.length" type="button" @click="undo">{{ t.bug.undo }}</button>
                    <span v-else class="mouse">{{ t.bug.drawOn }}</span>
                    <button type="button" class="draw" :aria-pressed="pen" @click="pen = !pen">{{ pen ? t.bug.drawn : t.bug.draw }}</button>
                  </template>
                </div>
              </template>
            </div>
          </div>
          <div class="along">
            <span>{{ t.bug.goesWithIt }}</span>
            <label v-if="recordsFlights()"><input v-model="along.flight" type="checkbox"> {{ t.bug.withFlight }}</label>
            <label><input v-model="along.log" type="checkbox"> {{ t.bug.withLog }}</label>
            <label v-if="bugAccount()" class="contact"><input v-model="contact" type="checkbox"> {{ t.bug.contact }}</label>
          </div>
          <div class="acts">
            <button type="button" @click="close">{{ t.bug.cancel }}</button>
            <button class="main" :disabled="sending || bugPicture === undefined">{{ sending ? t.bug.sending : t.bug.send }}</button>
          </div>
        </template>
      </form>
    </div>
  </div>
</template>

<style scoped>
.bug { color: #eef3f7; font: 15px/1.4 system-ui, sans-serif; }
button {
  min-height: 40px; padding: 0 16px; font: inherit; color: inherit; background: #17222e; border: 1px solid #2c3d4e; border-radius: 8px; cursor: pointer;
}
button:focus-visible, textarea:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
/* Over the screens of the game, its failure notice (z-index 100) too. */
.tab {
  position: fixed; left: env(safe-area-inset-left); top: 50%; z-index: 110; transform: translateY(-50%); box-sizing: border-box;
  width: 24px; min-height: 40px; padding: 0; border-left: 0; border-radius: 0 8px 8px 0; background: rgb(13 20 28 / 0.6); opacity: 0.55;
}
.tab:hover, .tab:focus-visible, .tab.seen { opacity: 1; }
.tab::before { content: ''; position: absolute; inset: -4px -8px -4px 0; } /* a finger's width */
.tab svg { display: block; width: 18px; height: 18px; margin: auto; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
.tab.seen::after { content: ''; position: absolute; top: 3px; right: 3px; width: 7px; height: 7px; border-radius: 50%; background: #ff5a4f; }
.alert {
  position: fixed; left: calc(32px + env(safe-area-inset-left)); top: 50%; transform: translateY(-50%); z-index: 110; display: flex; align-items: center; gap: 8px;
  max-width: min(420px, calc(100vw - 48px)); box-sizing: border-box; padding: 8px 8px 8px 14px; border-radius: 10px; background: #0d141cf2; border: 1px solid #2c3d4e;
}
.alert span { flex: 1; }
.alert button { flex: none; }
.quiet { border-color: transparent; background: none; padding: 0 12px; }
.veil { position: fixed; inset: 0; box-sizing: border-box; z-index: 120; display: grid; place-items: center; padding: max(12px, env(safe-area-inset-top)) 12px 12px; background: #000a; overflow: auto; }
.dlg {
  box-sizing: border-box; width: min(760px, 100%); max-height: 100%; overflow: auto; display: flex; flex-direction: column; gap: 12px;
  --pad: 18px; padding: var(--pad); border-radius: 12px; background: #0f1822; border: 1px solid #2c3d4e;
}
h2, p { margin: 0; }
h2 { font-size: 19px; }
.parts { display: grid; grid-template-columns: 1fr 1.3fr; gap: 14px; }
.parts > * { min-width: 0; } /* a long file name is cut, not the dialog made wider */
.say { display: flex; flex-direction: column; gap: 6px; }
textarea {
  flex: 1; min-height: 130px; box-sizing: border-box; width: 100%; padding: 10px; resize: vertical; font: inherit; color: inherit; background: #0a1017; border: 1px solid #2c3d4e; border-radius: 8px;
}
canvas { display: block; width: auto; height: auto; max-width: 100%; max-height: 46vh; margin: auto; border-radius: 6px; cursor: crosshair; touch-action: pan-y; } /* the game's own canvas takes every touch (App.vue) */
canvas.pen { touch-action: none; outline: 2px solid #ff5a4f; }
.draw { display: none; }
@media (any-pointer: coarse) { .draw { display: block; } .mouse { display: none; } }
canvas.out { opacity: 0.2; }
.add { align-self: flex-start; display: flex; align-items: center; min-height: 40px; box-sizing: border-box; padding: 0 14px; border: 1px dashed #4a6076; border-radius: 8px; cursor: pointer; }
.add input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.add:focus-within { outline: 3px solid #6fd0ff; outline-offset: 2px; }
.added { margin: 0; padding: 0; list-style: none; }
.added li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.added span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.added button { border-color: transparent; background: none; }
.refused { color: #ffb3a8; font-size: 13px; }
.under { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; font-size: 13px; }
.under span, .along { color: #a9b8c6; font-size: 13px; }
.along { display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; }
.along span { flex: 1 1 100%; }
.along label { min-height: 36px; color: #eef3f7; font-size: 14px; }
.along .contact { flex: 1 1 100%; }
.contact input { flex: none; }
.under label, .along label { display: flex; align-items: center; gap: 6px; }
.under button { min-height: 36px; padding: 0 10px; white-space: nowrap; }
/* Always in sight, however far the dialog scrolls. */
.acts { position: sticky; bottom: calc(-1 * var(--pad)); margin: 0 calc(-1 * var(--pad)) calc(-1 * var(--pad)); padding: 10px var(--pad) var(--pad); background: inherit; display: flex; justify-content: flex-end; gap: 10px; }
.main { background: #1c6ea4; border-color: #3d9bd8; font-weight: 600; }
.main:disabled { opacity: 0.6; cursor: default; }
.number { display: flex; align-items: center; gap: 12px; }
.number b { font: 700 24px/1.2 ui-monospace, monospace; user-select: all; }
@media (orientation: portrait) and (max-width: 640px) {
  .alert { line-height: 1.25; }
  /* Above the start menu's Fly bar: in the middle it would cover the aircraft's name and setup. In flight the sticks are down there. */
  :global(body:has(.start) .bug > .alert) { left: 8px; right: 8px; top: auto; bottom: calc(64px + env(safe-area-inset-bottom)); transform: none; max-width: none; }
  /* With Resume beside New flight the bar is taller: measured from the bar itself where the browser can (Chrome 125, Safari 26). */
  @supports (bottom: anchor(--start-bar top)) {
    :global(body:has(.start) .bug > .alert) { bottom: calc(anchor(--start-bar top, 56px) + 8px); }
  }
  .alert button { padding: 0 12px; }
  .parts { grid-template-columns: 1fr; }
  textarea { min-height: 84px; }
  canvas { max-height: 38vh; }
}
@media (orientation: landscape) and (max-height: 500px) {
  /* Between the quick buttons and the flight data, clear of the sticks. */
  .tab { top: max(50px, calc(42px + env(safe-area-inset-top))); transform: none; min-height: 27px; height: 27px; }
  .tab::before { inset: 0 -12px 0 0; }
  .alert { top: 50px; transform: none; }
  .dlg { --pad: 12px; gap: 8px; }
  textarea { min-height: 70px; }
  canvas { max-height: 42vh; }
}
/* Written in over a keyboard: the words fill what it leaves. */
.low { --top: max(4px, env(safe-area-inset-top)); place-items: start center; padding: var(--top) 4px 4px; } /* Android shows its status bar with the keyboard */
.low .dlg { --pad: 8px; }
.low h2, .low label[for] { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.low .parts { grid-template-columns: 1fr; }
.low textarea { flex: none; height: calc(var(--seen) - var(--top) - 34px); min-height: 0; resize: none; }
.low .acts { position: static; }
</style>
