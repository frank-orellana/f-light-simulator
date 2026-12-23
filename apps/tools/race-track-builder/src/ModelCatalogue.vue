<script setup lang="ts">
// Every model with its picture, to search by name and narrow by category (docs/MODELS.md, "The
// catalogue"). The page opens it to pick one: to edit, to place, or to copy into another.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { searchCatalogue } from '@f-light/core/model/catalogue';
import { MODEL_CATEGORIES, type Model, type ModelCategory } from '@f-light/core/model/model';
import { modelBounds } from '@f-light/core/model/solids';
import { t } from './i18n';
import { modelName } from './i18n/modelNames';
import { lastLooked } from './lastLooked';
import { pictureOf } from './modelPictures';

const props = defineProps<{ models: readonly Model[]; current?: string; title: string }>();
const emit = defineEmits<{ pick: [id: string]; close: [] }>();
const tc = computed(() => t.catalogue);

const dialog = ref<HTMLDialogElement>();
const search = ref<HTMLInputElement>();
const query = ref(lastLooked.query);
const category = ref<ModelCategory | undefined>(lastLooked.category);
watch([query, category], () => { Object.assign(lastLooked, { query: query.value, category: category.value }); });

const entries = computed(() => props.models.map((model) => ({
  id: model.id, name: modelName(model.id), model, category: model.category, categoryName: model.category && tc.value.categories[model.category],
})));
/** What the words find in every category: the buttons count these. */
const matching = computed(() => searchCatalogue(entries.value, query.value));
const found = computed(() => matching.value.filter((e) => !category.value || e.category === category.value));
const counts = computed(() => MODEL_CATEGORIES
  .map((k) => ({ k, n: matching.value.filter((e) => e.category === k).length }))
  .filter(({ k, n }) => n || k === category.value));

const sizeOf = (model: Model) => {
  const { min, max } = modelBounds(model), show = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: v < 1 ? 2 : 1 });
  return tc.value.size(show(max[0] - min[0]), show(max[1] - min[1]), show(max[2] - min[2]));
};

// Pictures are drawn as their cards come into sight.
const pictures = ref<Record<string, string>>({});
const models = computed(() => new Map(props.models.map((m) => [m.id, m])));
let watcher: IntersectionObserver | undefined;
const watched = new WeakSet<Element>();
const cardsShown = () => Array.from(dialog.value?.querySelectorAll<HTMLElement>('[data-id]') ?? []);
function watchCards() {
  for (const card of cardsShown()) {
    if (!watched.has(card)) watcher?.observe(card);
    watched.add(card);
  }
}
watch(found, () => { nextTick(watchCards).catch(console.error); });

/** The arrows go from card to card; from the search box, down goes to the first. */
function onArrow(e: KeyboardEvent) {
  const cards = cardsShown(), at = cards.indexOf(document.activeElement as HTMLElement);
  if (at < 0) {
    if (e.key !== 'ArrowDown') return;
    cards[0]?.focus();
  } else {
    const across = cards.filter((c) => c.offsetTop === cards[0].offsetTop).length;
    const to = at + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across }[e.key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'];
    (to < 0 ? search.value : cards[Math.min(to, cards.length - 1)])?.focus();
  }
  e.preventDefault();
}
const pickFirst = () => { if (found.value.length) emit('pick', found.value[0].id); };

onMounted(() => {
  dialog.value!.showModal();
  search.value!.select();
  watcher = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      const id = (target as HTMLElement).dataset.id!, model = models.value.get(id);
      if (!isIntersecting || !model) continue;
      watcher!.unobserve(target);
      pictureOf(model).then((url) => { pictures.value[id] = url; }).catch(console.error);
    }
  }, { root: dialog.value!.querySelector('.cards') });
  watchCards();
});
onBeforeUnmount(() => watcher?.disconnect());
</script>

<template>
  <dialog ref="dialog" class="catalogue" :aria-label="title" @close="emit('close')" @click.self="emit('close')" @keydown.stop>
    <div class="inside" @keydown.left="onArrow" @keydown.right="onArrow" @keydown.up="onArrow" @keydown.down="onArrow">
      <header>
        <b>{{ title }}</b>
        <input ref="search" v-model="query" type="search" :placeholder="tc.search" :aria-label="tc.search" :title="tc.searchTip" spellcheck="false" @keydown.enter="pickFirst" @keydown.left.stop @keydown.right.stop>
        <span class="count" aria-live="polite">{{ tc.found(found.length) }}</span>
        <button :title="tc.closeTip" :aria-label="tc.closeTip" @click="emit('close')">✕</button>
      </header>
      <div class="kinds" role="group" :aria-label="tc.category">
        <button :aria-pressed="!category" :title="tc.allTip" @click="category = undefined">{{ tc.all }} <span>{{ matching.length }}</span></button>
        <button v-for="{ k, n } in counts" :key="k" :aria-pressed="category === k" :title="tc.categoryTip" @click="category = category === k ? undefined : k">{{ tc.categories[k] }} <span>{{ n }}</span></button>
      </div>
      <div class="cards">
        <button v-for="e in found" :key="e.id" :data-id="e.id" class="card" :class="{ on: e.id === current }" :title="`${e.id} · ${sizeOf(e.model)}`" @click="emit('pick', e.id)">
          <img v-if="pictures[e.id]" :src="pictures[e.id]" alt=""><span v-else class="waiting" />
          <b>{{ e.name }}</b><small>{{ sizeOf(e.model) }}</small>
        </button>
        <p v-if="!found.length" class="none">{{ tc.none }}</p>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.catalogue { width: min(1120px, 94vw); height: min(780px, 90vh); padding: 0; color: #e6edf3; background: #121c26; border: 1px solid #415872; border-radius: 10px; }
.catalogue::backdrop { background: #03090eb3; }
.inside { display: flex; flex-direction: column; height: 100%; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 14px 8px; }
header b { font-size: 15px; }
input { flex: 1; min-width: 160px; font-size: 15px; }
input, button { font-family: inherit; color: inherit; background: #17222e; border: 1px solid #2c3d4e; border-radius: 6px; padding: 6px 10px; }
button { cursor: pointer; }
.count { color: #a9bac9; }
.kinds { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 10px; }
.kinds button { padding: 3px 10px; border-radius: 14px; }
.kinds button[aria-pressed='true'] { background: #26415a; border-color: #4f86b8; }
.kinds span { color: #8fa1b3; }
.cards { position: relative; flex: 1; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); grid-auto-rows: max-content; align-content: start; gap: 10px; padding: 4px 14px 14px; }
.card { display: flex; flex-direction: column; gap: 2px; padding: 0 0 6px; overflow: hidden; text-align: left; }
.card:hover, .card:focus-visible { border-color: #7fb6e6; }
.card.on { border-color: #ff8a3d; }
.card img, .waiting { display: block; width: 100%; aspect-ratio: 264 / 192; background: #29394c; }
.card b, .card small { padding: 0 8px; }
.card b { font-weight: 600; }
.card small { color: #8fa1b3; }
@media (max-width: 560px) {
  header { justify-content: space-between; }
  header b { flex: 1; }
  input { order: 1; flex-basis: 100%; }
}
.none { grid-column: 1 / -1; color: #a9bac9; }
</style>
