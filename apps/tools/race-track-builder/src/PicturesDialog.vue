<script setup lang="ts">
// The pictures materials use, the open model's first: one large, with its size, what it weighs, where it is
// from, and each model and material that uses it (docs/MODELS.md, "Pictures").
import { computed, onMounted, ref, watch } from 'vue';
import { usedMaterials } from '@f-light/core/model/edits';
import { CUTOUT, sourcesOf, type Model, type ModelPart } from '@f-light/core/model/model';
import { t } from './i18n';
import { modelName } from './i18n/modelNames';
import { pictureUrl, type Surface } from './modelsServer';
import { measured, type Measures } from './surfacePixels';

const props = defineProps<{ model: Model; models: readonly Model[]; surfaces: readonly Surface[]; first?: string; material?: string }>();
const emit = defineEmits<{ use: [file: string, seeThrough: boolean]; close: [] }>();
const tw = computed(() => t.model.pictures);

const materialsWith = (m: Model, file: string) => Object.entries(m.materials).filter(([, look]) => look.texture?.file === file);
const mine = computed(() => props.surfaces.filter((s) => materialsWith(props.model, s.file).length));
const groups = computed(() => [
  { title: tw.value.here, list: mine.value }, { title: tw.value.others, list: props.surfaces.filter((s) => !mine.value.includes(s)) },
].filter((g) => g.list.length));

const picked = ref(props.first ?? mine.value[0]?.file ?? props.surfaces[0]?.file);
const shown = computed(() => props.surfaces.find((s) => s.file === picked.value));
const pixels = ref<Measures>(), failed = ref(false);
watch(picked, async (file) => {
  pixels.value = undefined;
  failed.value = false;
  if (!file) return;
  try {
    const its = await measured(file);
    if (file === picked.value) pixels.value = its;
  } catch (e) {
    console.error(e);
    if (file === picked.value) failed.value = true;
  }
}, { immediate: true });

const round = (v: number, digits = 0) => v.toLocaleString(undefined, { maximumFractionDigits: digits });
const facts = computed(() => {
  const p = pixels.value;
  if (!p || !shown.value) return [];
  return [
    tw.value.size(p.width, p.height, shown.value.file.split('.').pop()!.toUpperCase()),
    tw.value.weight(round(shown.value.bytes / 1000)),
    tw.value.memory(round((p.width * p.height * 4 * 4) / 3 / 1e6, 1)), // 4 bytes a pixel, and a third more for its smaller copies
    p.seeThrough ? tw.value.seeThrough(round((1 - p.solid) * 100), CUTOUT * 100) : tw.value.opaque,
  ];
});
/** The outside model it came inside of: that model's file has its source. */
const cameIn = computed(() => {
  const id = /^(.+)-\d+\.\w+$/.exec(shown.value?.file ?? '')?.[1], from = props.models.find((m) => m.id === id);
  return from && { name: modelName(from.id), credit: sourcesOf(from).filter((s) => s.origin !== 'own').map((s) => s.credit ?? t.catalogue.details.source(s.origin, s.licence)).join(' · ') };
});

/** The parts that are drawn: not those only there to be hit. A group's `seen` holds for what is in it. */
const drawn = (parts: readonly ModelPart[], around?: ModelPart['seen']): ModelPart[] => parts.flatMap((p) => {
  const seen = p.seen ?? around;
  return p.shape === 'group' ? drawn(p.parts, seen) : seen === 'never' ? [] : [p];
});
/** The open model's materials with it. An outside piece places a picture as its own file does, whatever the size. */
const looks = computed(() => {
  if (!shown.value) return [];
  const parts = drawn(props.model.parts), all = usedMaterials(parts), sized = usedMaterials(parts.filter((p) => p.shape !== 'mesh' && p.shape !== 'foliage'));
  return materialsWith(props.model, shown.value.file).map(([name, look]) => ({
    name, colour: look.colour,
    lines: [
      all.has(name) && !sized.has(name) ? tw.value.byFile
        : tw.value.covers(round(look.texture!.size, 2), pixels.value ? round(pixels.value.width / look.texture!.size) : '…'),
      tw.value.tint(look.colour), ...(look.texture!.cutout ? [tw.value.cutout] : []), ...(all.has(name) ? [] : [tw.value.unusedMaterial]),
    ],
  }));
});
const elsewhere = computed(() => (shown.value ? props.models.filter((m) => m.id !== props.model.id && materialsWith(m, shown.value!.file).length)
  .map((m) => `${modelName(m.id)} (${materialsWith(m, shown.value!.file).map(([name]) => name).join(', ')})`) : []));

const dialog = ref<HTMLDialogElement>();
onMounted(() => { dialog.value!.showModal(); });
</script>

<template>
  <dialog ref="dialog" class="pictures" :aria-label="tw.title" @close="emit('close')" @click.self="emit('close')" @keydown.stop>
    <div class="inside">
      <header><b>{{ tw.title }}</b><button :title="tw.closeTip" :aria-label="tw.closeTip" @click="emit('close')">✕</button></header>
      <div class="shelf">
        <nav>
          <template v-for="g in groups" :key="g.title">
            <h3>{{ g.title }}</h3>
            <button v-for="s in g.list" :key="s.file" :aria-pressed="s.file === picked" @click="picked = s.file">
              <img class="see" :src="pictureUrl(s.file)" alt="" loading="lazy">{{ s.file }}
            </button>
          </template>
          <p v-if="!surfaces.length">{{ tw.none }}</p>
        </nav>
        <a v-if="shown" class="large" :href="pictureUrl(shown.file)" target="_blank" :title="tw.fullTip"><img class="see" :src="pictureUrl(shown.file)" :alt="shown.file"></a>
        <aside v-if="shown">
          <b>{{ shown.file }}</b>
          <p v-if="failed">{{ tw.unreadable }}</p>
          <div v-for="line in facts" :key="line">{{ line }}</div>
          <div v-if="shown.from === 'own'">{{ tw.own }}</div>
          <div v-else-if="shown.from">CC0: <a :href="shown.from" target="_blank" rel="noreferrer">{{ shown.from }}</a></div>
          <div v-else-if="cameIn">{{ tw.cameIn(cameIn.name) }}<template v-if="cameIn.credit"> · {{ cameIn.credit }}</template></div>
          <div v-else class="warn">{{ tw.unknown }}</div>
          <template v-if="looks.length">
            <h3>{{ tw.here }}</h3>
            <div v-for="l in looks" :key="l.name" class="user"><i class="swatch" :style="{ background: l.colour }" /><b>{{ l.name }}</b><div v-for="line in l.lines" :key="line">{{ line }}</div></div>
          </template>
          <h3>{{ tw.elsewhere }}</h3>
          <div v-for="line in elsewhere" :key="line">{{ line }}</div>
          <div v-if="!elsewhere.length">{{ tw.nowhere }}</div>
          <button v-if="material && model.materials[material]?.texture?.file !== shown.file" class="primary" :disabled="!pixels" :title="tw.useTip" @click="emit('use', shown.file, pixels!.seeThrough)">{{ tw.use(material) }}</button>
        </aside>
      </div>
    </div>
  </dialog>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.pictures { width: min(1100px, 94vw); height: min(680px, 90vh); padding: 0; color: #e6edf3; background: #121c26; border: 1px solid #415872; border-radius: 10px; }
.pictures::backdrop { background: #03090eb3; }
.inside { display: flex; flex-direction: column; height: 100%; }
header { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; font-size: 15px; }
.shelf { flex: 1; display: flex; min-height: 0; }
nav { flex: 0 0 200px; overflow: auto; padding: 0 10px 14px 14px; }
nav button { display: flex; align-items: center; gap: 8px; width: 100%; margin-bottom: 4px; text-align: left; overflow-wrap: anywhere; }
nav img { flex: none; width: 44px; height: 44px; object-fit: contain; }
.large { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; padding: 0 4px 14px; }
.large img { max-width: 100%; max-height: 100%; }
.shelf aside { flex: 0 0 290px; box-sizing: border-box; padding: 0 14px 14px; background: none; overflow-wrap: anywhere; }
.user { margin-bottom: 6px; }
.warn { color: #ffc98a; }
.primary { margin-top: 12px; }
@media (max-width: 860px) { .shelf { flex-direction: column; overflow: auto; } nav, .large, .shelf aside { flex: none; } }
</style>
