<script setup lang="ts">
// Settings, General: the maps, races and world scenery this device keeps, with their size; a map can be
// kept whole for offline flights, and everything removed (platform/placeFiles.ts, courseContent.ts).
import { computed, onMounted, ref } from 'vue';
import { t } from '../i18n';
import { downloadedCourses, mapScenery, removeCourse } from '../platform/courseContent';
import { PLACES_BASE_URL, type ResolvedPlaceEntry } from '../platform/places';
import { isWhole, keepPlace, removePlace, storedPlaces, unkeepPlace } from '../platform/placeFiles';
import { clearTiles } from '../render/worldFiles';

/** The map and race of the flight under way: they cannot be removed under it. */
defineProps<{ inUse?: { map?: string; track?: string } }>();

const labels = computed(() => t.downloads);
const races = computed(() => downloadedCourses());
const megabytes = (bytes: number) => labels.value.size((bytes / 1e6).toFixed(1));
const placeName = (entry: ResolvedPlaceEntry) => t.maps[entry.slug as keyof typeof t.maps]?.name ?? entry.name;
const raceName = (key: string) => {
  const id = key.slice('race:'.length);
  return t.raceTracks[id as keyof typeof t.raceTracks]?.name ?? id;
};

/** All the browser keeps for the game; undefined: it does not say. */
const used = ref<number>();
async function measure() {
  used.value = (await navigator.storage?.estimate?.().catch(() => undefined))?.usage;
}
onMounted(measure);

/** The place being downloaded, and how much of it is here. */
const keeping = ref<{ slug: string; part: number }>();
const failed = ref('');
async function toggle(entry: ResolvedPlaceEntry, kept: boolean) {
  if (keeping.value) return;
  failed.value = '';
  if (kept) return unkeepPlace(entry);
  keeping.value = { slug: entry.slug, part: 0 };
  try {
    await mapScenery(entry.slug); // its objects and roads, which are a download of their own
    await keepPlace(entry, (part) => { keeping.value = { slug: entry.slug, part }; });
  } catch {
    failed.value = entry.slug;
  } finally {
    keeping.value = undefined;
    await measure();
  }
}
async function drop(entry: ResolvedPlaceEntry) {
  if (!confirm(labels.value.confirmRemove(placeName(entry)))) return;
  await removePlace(entry);
  await measure();
}
async function dropRace(file: (typeof races.value)[number]) {
  if (!confirm(labels.value.confirmRemove(raceName(file.key)))) return;
  await removeCourse(file, new Set(storedPlaces.value.filter(isWhole).map((p) => p.entry.slug)));
  await measure();
}
async function dropTiles() {
  await clearTiles();
  await measure();
}
function noteOf(place: (typeof storedPlaces.value)[number]) {
  const { entry, kept } = place;
  if (keeping.value?.slug === entry.slug) return labels.value.keeping(Math.floor(keeping.value.part * 100));
  if (failed.value === entry.slug) return labels.value.failed;
  return `${megabytes(entry.bytes)} · ${kept ? labels.value.kept : isWhole(place) ? labels.value.here : labels.value.partly}`;
}
</script>

<template>
  <section v-if="PLACES_BASE_URL || storedPlaces.length || races.length" class="downloads">
    <h2>{{ labels.title }}</h2>
    <p class="detail">{{ labels.note }}</p>
    <div v-for="p in storedPlaces" :key="p.entry.slug + p.entry.version" class="item">
      <div class="about">
        <b>{{ placeName(p.entry) }}</b>
        <span class="detail" :role="failed === p.entry.slug ? 'alert' : undefined">{{ noteOf(p) }}</span>
      </div>
      <div class="btns">
        <button :aria-pressed="p.kept" :disabled="!!keeping" :title="labels.keepTip" @click="toggle(p.entry, p.kept)">{{ labels.keep }}</button>
        <button class="danger" :disabled="!!keeping || inUse?.map === p.entry.slug" :title="inUse?.map === p.entry.slug ? labels.inUse : labels.removeTip" @click="drop(p.entry)">{{ labels.remove }}</button>
      </div>
    </div>
    <div v-for="file in races" :key="file.key" class="item">
      <div class="about"><b>{{ raceName(file.key) }}</b><span class="detail">{{ labels.race }}</span></div>
      <div class="btns">
        <button class="danger" :disabled="!!inUse?.track && file.key === 'race:' + inUse.track" :title="labels.removeTip" @click="dropRace(file)">{{ labels.remove }}</button>
      </div>
    </div>
    <div class="item">
      <div class="about"><b>{{ labels.tiles }}</b><span class="detail">{{ labels.tilesNote }}</span></div>
      <div class="btns"><button :title="labels.tilesNote" @click="dropTiles">{{ labels.clear }}</button></div>
    </div>
    <p v-if="used !== undefined" class="detail">{{ labels.used(megabytes(used)) }}</p>
  </section>
</template>

<style scoped>
.downloads h2 { margin: 10px 0 2px; font: 700 19px 'Barlow Condensed', Barlow, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; color: #6fd0ff; }
.detail { display: block; margin: 2px 0 4px; font-size: 13px; line-height: 1.35; color: #a9bac9; overflow-wrap: anywhere; }
.item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 8px 0; border-top: 1px solid #1d2b39; }
.about { flex: 1 1 160px; min-width: 0; }
.about b { display: block; font-weight: 600; }
.btns { display: flex; flex-wrap: wrap; gap: 8px; }
button {
  min-height: 40px; padding: 0 14px; font: inherit; font-weight: 600; color: inherit; cursor: pointer;
  border: 1px solid #2c3d4e; border-radius: 10px; background: #17222e;
}
button:disabled { cursor: not-allowed; opacity: 0.45; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
[aria-pressed='true'] { background: #eef3f7; border-color: #eef3f7; color: #0d141c; }
.danger { color: #ffb0b0; border-color: #6b3a3a; }
</style>
