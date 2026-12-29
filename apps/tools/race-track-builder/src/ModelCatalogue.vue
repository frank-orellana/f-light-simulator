<script setup lang="ts">
// Every model with its picture, to search by name and narrow by category or set (docs/MODELS.md, "The
// catalogue"), and beside them the one looked at: large, with what to know before using it. The
// page opens it to pick one: to edit, to place, or to copy into another.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { searchCatalogue } from '@f-light/core/model/catalogue';
import { MODEL_CATEGORIES, MODEL_THEMES, sourcesOf, type Model } from '@f-light/core/model/model';
import { modelBounds, solidBoxes } from '@f-light/core/model/solids';
import { t } from './i18n';
import { modelName } from './i18n/modelNames';
import { countOf } from './modelCounts';
import { hasSeasons } from './forestTrees';
import { lastLooked, picked, recent, season, type Order, type Shelf } from './lastLooked';
import { pictureOf, showTurning } from './modelPictures';
import { FLOWN, MODEL_USES } from './modelUses';
import SeasonSelect from './SeasonSelect.vue';

const props = defineProps<{ models: readonly Model[]; current?: string; title: string }>();
const emit = defineEmits<{ pick: [id: string]; close: [] }>();
const tc = computed(() => t.catalogue);

const dialog = ref<HTMLDialogElement>();
const search = ref<HTMLInputElement>();
const query = ref(lastLooked.query);
const shelf = ref<Shelf | undefined>(lastLooked.shelf);
const order = ref<Order>(lastLooked.order);
watch([query, shelf, order], () => { Object.assign(lastLooked, { query: query.value, shelf: shelf.value, order: order.value }); });

const entries = computed(() => props.models.map((model) => ({
  id: model.id, name: modelName(model.id), model, category: model.category,
  categoryName: [model.category && tc.value.categories[model.category], ...(model.themes ?? []).map((k) => tc.value.themes[k])].filter(Boolean).join(' '),
})));
/** What the words find on every shelf: the buttons count these. */
const matching = computed(() => searchCatalogue(entries.value, query.value));
type Entry = typeof entries.value[number];
const isOn = ({ id, model }: Entry, k: Shelf) =>
  (k === 'recent' ? recent.value.includes(id) : model.category === k || !!model.themes?.some((theme) => theme === k));
/** Width, height and length, m: kept, as every card shows them each time the page is drawn. */
const sizes = new WeakMap<Model, number[]>();
function sidesOf(model: Model): number[] {
  let sides = sizes.get(model);
  if (!sides) {
    const { min, max } = modelBounds(model);
    sizes.set(model, sides = max.map((v, i) => v - min[i]));
  }
  return sides;
}
/** Its longest side: what tells a teacup from a windmill. */
const lengthOf = (model: Model) => Math.max(...sidesOf(model));
const found = computed(() => {
  const k = shelf.value, list = k ? matching.value.filter((e) => isOn(e, k)) : matching.value;
  if (order.value === 'size') return [...list].sort((a, b) => lengthOf(a.model) - lengthOf(b.model));
  if (order.value === 'triangles') return [...list].sort((a, b) => countOf(b.model, 'high') - countOf(a.model, 'high'));
  return k === 'recent' ? [...list].sort((a, b) => recent.value.indexOf(a.id) - recent.value.indexOf(b.id)) : list;
});
/** What the shelf shown weighs in all. */
const total = computed(() => {
  const sum = (detail: 'high' | 'low') => found.value.reduce((n, e) => n + countOf(e.model, detail), 0).toLocaleString();
  return tc.value.total(sum('high'), sum('low'));
});
const countsOf = <K extends Shelf>(shelves: readonly K[]) => shelves
  .map((k) => ({ k, n: matching.value.filter((e) => isOn(e, k)).length }))
  .filter(({ k, n }) => n || k === shelf.value);
const categories = computed(() => countsOf(MODEL_CATEGORIES)), sets = computed(() => countsOf(MODEL_THEMES)), last = computed(() => countsOf(['recent'])[0]);
const setShelf = (k: Shelf) => { shelf.value = shelf.value === k ? undefined : k; };
watch([shelf, order], () => { dialog.value?.querySelector('.cards')?.scrollTo(0, 0); }, { flush: 'post' });
function pick(id: string) {
  picked(id);
  emit('pick', id);
}

const sizeOf = (model: Model) => {
  const [x, y, z] = sidesOf(model).map((v) => v.toLocaleString(undefined, { maximumFractionDigits: v < 1 ? 2 : 1 }));
  return tc.value.size(x, y, z);
};

// ---- The one looked at: under the mouse or with the focus, else the current one ----
const lookedAt = ref<string | undefined>(props.current);
const looked = computed(() => found.value.find((e) => e.id === lookedAt.value));
const about = computed(() => {
  if (!looked.value) return undefined;
  const { id, name, model } = looked.value, td = tc.value.details, boxes = solidBoxes(model).length;
  const uses = [...(FLOWN.has(id) ? [td.flown] : []), ...(MODEL_USES.has(id) ? [td.uses(MODEL_USES.get(id)!.join(', '))] : [])];
  return {
    id, name, shelves: [model.category && tc.value.categories[model.category], ...(model.themes ?? []).map((k) => tc.value.themes[k])].filter(Boolean).join(' · '),
    lines: [
      sizeOf(model), td.triangles(countOf(model, 'high').toLocaleString(), countOf(model, 'low').toLocaleString()), td.materials(Object.keys(model.materials).length),
      ...(model.placing ? [td.boxes(boxes)] : []), ...(model.placing?.stretch ? [td.stretch] : []), ...(model.placing?.bends ? [td.bends] : []),
      ...sourcesOf(model).map((s) => (s.origin === 'own' ? td.own : s.credit ?? td.source(s.origin, s.licence))),
    ],
    uses: uses.length ? uses : [td.unused],
  };
});
const large = ref<HTMLCanvasElement>();
let endTurning: (() => void) | undefined, waiting = 0;
// A moment later, so that sweeping over the cards does not build every model passed.
watch([() => looked.value?.model, large, season], ([model, canvas]) => {
  clearTimeout(waiting);
  waiting = window.setTimeout(() => {
    endTurning?.();
    // Hidden on a narrow screen: nothing to draw.
    endTurning = model && canvas?.offsetParent ? showTurning(model, canvas, season.value) : undefined;
  }, 90);
}, { flush: 'post' });
onBeforeUnmount(() => { clearTimeout(waiting); endTurning?.(); });

// Pictures are drawn as their cards come into sight, and again for another season.
const pictures = ref<Record<string, string>>({});
const asked = new Set<Model>();
function draw(model: Model) {
  const its = season.value;
  asked.add(model);
  pictureOf(model, its).then((url) => { if (its === season.value) pictures.value[model.id] = url; }).catch(console.error);
}
watch(season, () => { for (const model of asked) if (hasSeasons(model)) draw(model); });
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
const pickFirst = () => { if (found.value.length) pick(found.value[0].id); };

onMounted(() => {
  dialog.value!.showModal();
  search.value!.select();
  watcher = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      const id = (target as HTMLElement).dataset.id!, model = models.value.get(id);
      if (!isIntersecting || !model) continue;
      watcher!.unobserve(target);
      draw(model);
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
        <span class="count" aria-live="polite" :title="total">{{ tc.found(found.length) }}</span>
        <select v-model="order" @keydown.stop :title="tc.orderTip" :aria-label="tc.orderTip"><option v-for="k in (['name', 'size', 'triangles'] as const)" :key="k" :value="k">{{ tc.order[k] }}</option></select>
        <SeasonSelect v-if="found.some((e) => hasSeasons(e.model))" @keydown.stop />
        <button :title="tc.closeTip" :aria-label="tc.closeTip" @click="emit('close')">✕</button>
      </header>
      <div class="kinds" role="group" :aria-label="tc.category">
        <button :aria-pressed="!shelf" :title="tc.allTip" @click="shelf = undefined">{{ tc.all }} <span>{{ matching.length }}</span></button>
        <button v-if="last" :aria-pressed="shelf === 'recent'" :title="tc.recentTip" @click="setShelf('recent')">{{ tc.recent }} <span>{{ last.n }}</span></button>
        <button v-for="{ k, n } in categories" :key="k" :aria-pressed="shelf === k" :title="tc.categoryTip" @click="setShelf(k)">{{ tc.categories[k] }} <span>{{ n }}</span></button>
      </div>
      <div v-if="sets.length" class="kinds" role="group" :aria-label="tc.sets">
        <i>{{ tc.sets }}</i>
        <button v-for="{ k, n } in sets" :key="k" :aria-pressed="shelf === k" :title="tc.setTip" @click="setShelf(k)">{{ tc.themes[k] }} <span>{{ n }}</span></button>
      </div>
      <div class="shelf">
      <div class="cards">
        <button v-for="e in found" :key="e.id" :data-id="e.id" class="card" :class="{ on: e.id === current }" :title="`${e.id} · ${sizeOf(e.model)}`" @click="pick(e.id)" @pointerenter="lookedAt = e.id" @focus="lookedAt = e.id">
          <img v-if="pictures[e.id]" :src="pictures[e.id]" alt=""><span v-else class="waiting" />
          <b>{{ e.name }}</b><small>{{ sizeOf(e.model) }}</small><small>{{ tc.triangles(countOf(e.model, 'high').toLocaleString()) }}</small>
        </button>
        <p v-if="!found.length" class="none">{{ tc.none }}</p>
      </div>
      <aside :aria-label="tc.details.title">
        <template v-if="about">
          <canvas ref="large" />
          <b>{{ about.name }}</b>
          <small>{{ about.id }}<template v-if="about.shelves"> · {{ about.shelves }}</template></small>
          <div v-for="line in about.lines" :key="line">{{ line }}</div>
          <div v-for="line in about.uses" :key="line" class="uses" :title="tc.details.usesTip">{{ line }}</div>
        </template>
        <p v-else>{{ tc.details.hint }}</p>
      </aside>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.catalogue { width: min(1360px, 94vw); height: min(780px, 90vh); padding: 0; color: #e6edf3; background: #121c26; border: 1px solid #415872; border-radius: 10px; }
.catalogue::backdrop { background: #03090eb3; }
.inside { display: flex; flex-direction: column; height: 100%; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 14px 8px; }
header b { font-size: 15px; }
input { flex: 1; min-width: 160px; font-size: 15px; }
input, button, select { font-family: inherit; color: inherit; background: #17222e; border: 1px solid #2c3d4e; border-radius: 6px; padding: 6px 10px; }
button { cursor: pointer; }
.count { color: #a9bac9; }
.kinds { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 10px; }
.kinds button { padding: 3px 10px; border-radius: 14px; }
.kinds button[aria-pressed='true'] { background: #26415a; border-color: #4f86b8; }
.kinds span { color: #8fa1b3; }
.kinds i { align-self: center; font-style: normal; color: #a9bac9; }
.shelf { flex: 1; display: flex; min-height: 0; }
aside { display: flex; flex-direction: column; gap: 4px; flex: 0 0 300px; box-sizing: border-box; padding: 4px 14px 14px; overflow: auto; border-left: 1px solid #2c3d4e; }
aside canvas { width: 100%; aspect-ratio: 600 / 440; background: #29394c; border-radius: 6px; }
aside b { margin-top: 6px; font-size: 15px; }
aside small, aside p { color: #a9bac9; }
.uses { margin-top: 4px; color: #cfe3f5; }
.cards { position: relative; flex: 1; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); grid-auto-rows: max-content; align-content: start; gap: 10px; padding: 4px 14px 14px; }
.card { display: flex; flex-direction: column; gap: 2px; padding: 0 0 6px; overflow: hidden; text-align: left; }
.card:hover, .card:focus-visible { border-color: #7fb6e6; }
.card.on { border-color: #ff8a3d; }
.card img, .waiting { display: block; width: 100%; aspect-ratio: 264 / 192; background: #29394c; }
.card b, .card small { padding: 0 8px; }
.card b { font-weight: 600; }
.card small { color: #8fa1b3; }
@media (max-width: 860px) { aside { display: none; } }
@media (max-width: 560px) {
  header { justify-content: space-between; }
  header b { flex: 1; }
  input { order: 1; flex-basis: 100%; }
}
.none { grid-column: 1 / -1; color: #a9bac9; }
</style>
