<script setup lang="ts">
// The model's materials: their colours in a list, and the one opened below it. A slider or
// colour being dragged is shown (preview) and kept when let go (change).
import { computed, ref } from 'vue';
import { addMaterial, removeMaterial, renameMaterial, updateMaterial, usedMaterials } from '@f-light/core/model/edits';
import type { Model, ModelMaterial } from '@f-light/core/model/model';
import { t } from './i18n';
import { pictureUrl, type Surface } from './modelsServer';
import PicturePanel from './PicturePanel.vue';
import PicturesDialog from './PicturesDialog.vue';

const props = defineProps<{ model: Model; models: readonly Model[]; surfaces: Surface[] }>();
const emit = defineEmits<{ preview: [model: Model]; change: [model: Model]; surfaces: [] }>();
const tm = computed(() => t.model);
const tb = computed(() => t.builder);

/** Those that go from 0 to 1, and what they are when not given. */
const SHARES = { rough: 0.6, metal: 0, glow: 0, opacity: 1 } as const;
const opened = ref<string | null>(null);
/** The window with the pictures: open on one, or on the first (''). */
const looking = ref<string | null>(null);
const look = computed<ModelMaterial | undefined>(() => (opened.value === null ? undefined : props.model.materials[opened.value]));
const used = computed(() => usedMaterials(props.model.parts));
const valueOf = (e: Event) => (e.target as HTMLInputElement).value;

const patched = (patch: Partial<ModelMaterial>) => updateMaterial(props.model, opened.value!, patch);
function share(key: keyof typeof SHARES, e: Event) {
  const v = Number(valueOf(e));
  return patched({ [key]: v === SHARES[key] ? undefined : v });
}
type Texture = NonNullable<ModelMaterial['texture']>;
const changeTexture = (patch: Partial<Texture>) => emit('change', patched({ texture: { ...look.value!.texture!, ...patch } }));
function setTexture(file: string, cutout = look.value?.texture?.cutout) {
  emit('change', patched({ texture: file ? { file, size: look.value?.texture?.size ?? 1, ...(cutout ? { cutout } : {}) } : undefined }));
}
function added(file: string, seeThrough: boolean) {
  emit('surfaces');
  setTexture(file, seeThrough || undefined);
}
function use(file: string, seeThrough: boolean) {
  looking.value = null;
  setTexture(file, seeThrough || undefined);
}
function add() {
  const res = addMaterial(props.model, 'paint', look.value ? { ...look.value } : { colour: '#c8ccd0' });
  emit('change', res.model);
  opened.value = res.name;
}
function rename(e: Event) {
  const to = valueOf(e).trim(), next = renameMaterial(props.model, opened.value!, to);
  if (next === props.model) return void ((e.target as HTMLInputElement).value = opened.value!);
  emit('change', next);
  opened.value = to;
}
</script>

<template>
  <section @keydown.esc="opened = null">
    <h2>{{ tm.materials }}</h2>
    <ul class="steps">
      <li v-for="(m, name) in model.materials" :key="name" :class="{ on: opened === name }">
        <button class="link" :aria-expanded="opened === name" :title="tm.tips.openMaterial" @click="opened = opened === name ? null : String(name)">
          <i class="swatch" :style="{ background: m.colour }" />{{ name }}
        </button>
        <button v-if="m.texture" class="thumb" :title="tm.pictures.openTip(m.texture.file)" :aria-label="tm.pictures.openTip(m.texture.file)" @click="looking = m.texture.file"><img class="see" :src="pictureUrl(m.texture.file)" alt=""></button>
      </li>
    </ul>
    <div v-if="look && opened !== null" class="material">
      <div class="head"><b>{{ opened }}</b><button :title="tm.tips.closeMaterial" :aria-label="tm.tips.closeMaterial" @click="opened = null">✕</button></div>
      <label :title="tm.tips.look.name">{{ tm.look.name }}<input :value="opened" spellcheck="false" @change="rename"></label>
      <label :title="tm.tips.look.colour">{{ tm.look.colour }}<input type="color" :value="look.colour" @input="emit('preview', patched({ colour: valueOf($event) }))" @change="emit('change', patched({ colour: valueOf($event) }))"></label>
      <label v-for="(base, k) in SHARES" :key="k" :title="tm.tips.look[k]">{{ tm.look[k] }}: {{ look[k] ?? base }}
        <input type="range" min="0" max="1" step="0.05" :value="look[k] ?? base" @input="emit('preview', share(k, $event))" @change="emit('change', share(k, $event))">
      </label>
      <label class="check" :title="tm.tips.bothSides"><input type="checkbox" :checked="look.bothSides" @change="emit('change', patched({ bothSides: ($event.target as HTMLInputElement).checked || undefined }))">{{ tm.look.bothSides }}</label>
      <label :title="tm.tips.texture">{{ tm.look.texture }}
        <select :value="look.texture?.file ?? ''" @change="setTexture(valueOf($event))">
          <option value="">{{ tm.look.noTexture }}</option>
          <option v-for="{ file } in surfaces" :key="file" :value="file">{{ file }}</option>
        </select>
      </label>
      <button v-if="look.texture" class="thumb wide" :title="tm.pictures.openTip(look.texture.file)" :aria-label="tm.pictures.openTip(look.texture.file)" @click="looking = look.texture.file"><img class="see" :src="pictureUrl(look.texture.file)" alt=""></button>
      <label v-if="look.texture" :title="tm.tips.look.textureSize">{{ tm.look.textureSize }}
        <input type="number" min="0.01" step="0.1" :value="look.texture.size" @change="changeTexture({ size: Number(valueOf($event)) })">
      </label>
      <label v-if="look.texture" class="check" :title="tm.tips.look.cutout"><input type="checkbox" :checked="look.texture.cutout" @change="changeTexture({ cutout: ($event.target as HTMLInputElement).checked || undefined })">{{ tm.look.cutout }}</label>
      <PicturePanel @added="added" />
      <button class="danger" :disabled="used.has(opened)" :title="tm.tips.removeMaterial" @click="emit('change', removeMaterial(model, opened))">{{ tb.remove }}</button>
    </div>
    <button :title="tm.tips.addMaterial" @click="add">+ {{ tm.addMaterial }}</button>
    <button class="all" :title="tm.pictures.allTip" @click="looking = ''">{{ tm.pictures.title }}…</button>
    <PicturesDialog v-if="looking !== null" :model="model" :models="models" :surfaces="surfaces" :first="looking || undefined" :material="opened ?? undefined" @use="use" @close="looking = null" />
  </section>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.thumb { flex: none; padding: 0; line-height: 0; overflow: hidden; }
.thumb img { width: 26px; height: 26px; object-fit: contain; }
.thumb.wide { width: 100%; margin-bottom: 6px; }
.thumb.wide img { width: 100%; height: 130px; }
.all { margin-left: 6px; }
.material { margin: 6px 0; padding: 6px; border: 1px solid #2c3d4e; border-radius: 6px; }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.steps { margin-bottom: 6px; }
input[type='color'] { width: 100%; height: 28px; padding: 2px; box-sizing: border-box; }
input[type='range'] { padding: 0; }
</style>
