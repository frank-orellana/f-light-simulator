<script setup lang="ts">
// The pictures of a bug report (BugReport.vue): the one looked at, to draw on, and all of them small below it.
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { BUG_PICTURES } from '@f-light/core/bugReport';
import { t } from '../i18n';
import { drawLines } from '../platform/bugPictures';
import type { DraftPicture } from '../platform/bugStore';

/** taking: one is on its way; failed: the last could not be made. */
const { taking } = defineProps<{ taking: boolean; failed: boolean; urlOf: (blob: Blob) => string }>();
const emit = defineEmits<{ another: [] }>();
const pictures = defineModel<DraftPicture[]>({ required: true }), at = defineModel<number>('at', { required: true });
const picture = computed(() => pictures.value.at(at.value)), sheet = useTemplateRef('sheet');

const image = shallowRef<ImageBitmap>();
/** The next picture has its room from the start: a button that moves as it comes is not pressed. It is as large as the screen (screenPicture.ts). */
const room = computed(() => {
  const { innerWidth: width, innerHeight: height } = window, scale = Math.min(devicePixelRatio, 2560 / Math.max(width, height));
  return image.value ?? { width: Math.round(width * scale), height: Math.round(height * scale) };
});
const waits = computed(() => taking || (!!picture.value && !image.value));
watch(() => picture.value?.blob, async (blob) => {
  const read = blob && await createImageBitmap(blob).catch(() => undefined);
  if (blob !== picture.value?.blob) return read?.close();
  image.value?.close();
  image.value = read;
}, { immediate: true });
onBeforeUnmount(() => { image.value?.close(); });
function redraw() {
  const on = sheet.value?.getContext('2d');
  if (!image.value || !on || !picture.value) return;
  on.drawImage(image.value, 0, 0);
  drawLines(on, picture.value.lines);
}
watch([image, sheet, picture], redraw, { flush: 'post' });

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
  const from = point(e);
  picture.value!.lines.push([from, from]);
  redraw();
}
function goOn(e: PointerEvent) {
  if (!drawing) return;
  picture.value!.lines.at(-1)!.push(point(e));
  redraw();
}
function undo() {
  picture.value!.lines.pop();
  redraw();
}
function takeOut() {
  drawing = false;
  pictures.value.splice(at.value, 1);
  at.value = Math.max(0, Math.min(at.value, pictures.value.length - 1));
}
</script>

<template>
  <div class="picture">
    <p v-if="failed && !taking">{{ t.bug.noPicture }}</p>
    <template v-if="picture || taking">
      <div class="sheet" :class="{ waits }">
        <canvas
          ref="sheet" :class="{ out: picture && !picture.send, pen }" :width="room.width" :height="room.height" :aria-label="t.bug.drawOn"
          @pointerdown="startLine" @pointermove="goOn" @pointerup="drawing = false" @pointercancel="drawing = false"
        />
        <p v-if="taking" role="status">{{ t.bug.taking }}</p>
      </div>
      <div class="under" :class="{ hidden: !picture }">
        <label><input v-if="picture" v-model="picture.send" type="checkbox"> {{ t.bug.withPicture }}</label>
        <template v-if="!picture || picture.send">
          <button v-if="picture?.lines.length" type="button" @click="undo">{{ t.bug.undo }}</button>
          <span v-else class="mouse">{{ t.bug.drawOn }}</span>
          <button type="button" class="draw" :aria-pressed="pen" @click="pen = !pen">{{ pen ? t.bug.drawn : t.bug.draw }}</button>
        </template>
        <button type="button" class="remove" @click="takeOut">{{ t.bug.removePicture }}</button>
      </div>
    </template>
    <div class="strip">
      <template v-if="pictures.length + Number(taking) > 1">
        <button v-for="(p, i) in pictures" :key="i" type="button" class="small" :class="{ out: !p.send }" :aria-label="t.bug.pictureNo(i + 1)" :aria-pressed="i === at" @click="at = i">
          <img :src="urlOf(p.blob)" alt="">
        </button>
        <span v-if="taking" class="small" />
      </template>
      <button v-if="pictures.length + Number(taking) < BUG_PICTURES.length" type="button" class="another" :disabled="taking" @click="emit('another')">{{ t.bug.another }}</button>
    </div>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped src="./bugButtons.css"></style>
<style scoped>
.picture { min-width: 0; }
p { margin: 0; }
canvas { display: block; width: auto; height: auto; max-width: 100%; max-height: 46vh; margin: auto; border-radius: 6px; cursor: crosshair; touch-action: pan-y; } /* the game's own canvas takes every touch (App.vue) */
.sheet { position: relative; }
.waits canvas { background: #0a1017; pointer-events: none; }
.sheet p { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; border-radius: 6px; background: #0a1017cc; }
.hidden { visibility: hidden; }
canvas.pen { touch-action: none; outline: 2px solid #ff5a4f; }
.draw { display: none; }
@media (any-pointer: coarse) { .draw { display: block; } .mouse { display: none; } }
.out { opacity: 0.2; }
.small.out { opacity: 0.45; }
.under { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 8px; min-height: 40px; font-size: 13px; }
.under span { color: #a9b8c6; }
.under label { min-height: 44px; display: flex; align-items: center; gap: 6px; }
.under button { min-height: 36px; padding: 0 10px; white-space: nowrap; }
.strip { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-top: 6px; }
.small { width: 64px; height: 44px; padding: 0; overflow: hidden; }
.small::after { content: none; }
span.small { box-sizing: border-box; border: 1px dashed #4a6076; border-radius: 8px; }
.small[aria-pressed=true] { outline: 2px solid #6fd0ff; }
.small img { display: block; width: 100%; height: 100%; object-fit: cover; }
.another { border-style: dashed; border-color: #4a6076; background: none; padding: 0 14px; }
@media (orientation: portrait) and (max-width: 640px) { canvas { max-height: 28vh; } }
@media (orientation: landscape) and (max-height: 500px) { canvas { max-height: 42vh; } }
</style>
