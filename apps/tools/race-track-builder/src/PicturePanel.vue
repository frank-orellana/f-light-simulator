<script setup lang="ts">
// Adds a picture for materials: its file, made small enough, and where it is from.
import { computed, ref } from 'vue';
import { t } from './i18n';
import { addSurface } from './modelsServer';

const emit = defineEmits<{ added: [file: string, seeThrough: boolean] }>();
const tp = computed(() => t.model.picture);

/** Pixels a side, and bytes: larger is made smaller, as the picture goes inside every model that uses it. */
const SIDE = 1024, BYTES = 300_000;

const file = ref<File>(), name = ref(''), origin = ref<'own' | 'free'>('free'), page = ref('');
const busy = ref(false), message = ref('');

function choose(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0];
  message.value = '';
  // A first name from the file's: letters and digits, the first a small letter.
  const words = file.value?.name.replace(/\.\w+$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean) ?? [];
  if (!name.value) name.value = words.map((w, i) => (i ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1)).join('').replace(/^\d+/, '');
}

/** The picture as it is kept, and whether one can see through some of it. */
async function prepared(from: File): Promise<{ picture: Blob; seeThrough: boolean }> {
  const image = await createImageBitmap(from).catch(() => { throw new Error('picture'); });
  const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const paper = canvas.getContext('2d', { willReadFrequently: true })!;
  paper.imageSmoothingQuality = 'high';
  paper.drawImage(image, 0, 0, canvas.width, canvas.height);
  const seeThrough = paper.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v < 128);
  if (scale === 1 && from.size <= BYTES && ['image/png', 'image/jpeg'].includes(from.type)) return { picture: from, seeThrough };
  const picture = await new Promise<Blob | null>((done) => { canvas.toBlob(done, seeThrough ? 'image/png' : 'image/jpeg', 0.88); });
  if (!picture) throw new Error('picture');
  return { picture, seeThrough };
}

async function add() {
  if (!file.value || busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    if (origin.value === 'free' && !page.value.trim()) throw new Error('page');
    const { picture, seeThrough } = await prepared(file.value);
    emit('added', await addSurface(name.value.trim(), picture, origin.value === 'free' ? page.value.trim() : ''), seeThrough);
    name.value = page.value = '';
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e), known: Record<string, string> = tp.value.problems;
    message.value = tp.value.failed(Object.hasOwn(known, why) ? known[why] : why);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <details>
    <summary :title="tp.tips.title">{{ tp.title }}</summary>
    <label :title="tp.tips.file">{{ tp.file }}<input type="file" accept="image/png,image/jpeg,image/webp" @change="choose"></label>
    <label :title="tp.tips.name">{{ tp.name }}<input v-model="name" spellcheck="false"></label>
    <label :title="tp.tips.origin">{{ tp.origin }}
      <select v-model="origin"><option value="free">{{ tp.free }}</option><option value="own">{{ tp.own }}</option></select>
    </label>
    <label v-if="origin === 'free'" :title="tp.tips.page">{{ tp.page }}<input v-model="page" type="url" spellcheck="false" placeholder="https://"></label>
    <button :disabled="busy || !file" :title="tp.tips.add" @click="add">{{ tp.add }}</button>
    <p v-if="message" class="hint" role="alert">{{ message }}</p>
  </details>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
summary { cursor: pointer; margin: 8px 0; }
</style>
