<script setup lang="ts">
// The geodata UI: Places (home) and a place's steps; Sources and Storage beside them.
import { onMounted, onBeforeUnmount } from 'vue';
import { i18n, setLang, t } from '../i18n/index.ts';
import PlacePage from './pages/PlacePage.vue';
import PlacesPage from './pages/PlacesPage.vue';
import ReleasesPage from './pages/ReleasesPage.vue';
import SourcesPage from './pages/SourcesPage.vue';
import StoragePage from './pages/StoragePage.vue';
import { checkGame, loadPlaces, loadSources, store } from './store.ts';
import { go, route } from './util.ts';

let timer: ReturnType<typeof setInterval> | undefined;
let live: EventSource | undefined;
onBeforeUnmount(() => { clearInterval(timer); live?.close(); });
onMounted(() => {
  document.documentElement.lang = i18n.realCurrentLang;
  loadPlaces().catch(console.error);
  loadSources().catch(console.error);
  checkGame().catch(console.error);
  timer = setInterval(() => { checkGame().catch(console.error); }, 15000);
  // The server tells when its sources table changed, and its boot id: a new one means it restarted.
  let boot = '';
  live = new EventSource('/api/live');
  live.onmessage = (e) => {
    if (e.data === 'sources') return loadSources().catch(console.error);
    if (boot && e.data !== boot) location.reload();
    boot = e.data;
  };
});
</script>

<template>
  <div class="app">
    <header class="top">
      <div class="brand" :data-tip="t.top.brandTip"><span class="dot"></span>{{ t.top.brand }}</div>
      <nav class="nav">
        <a :class="{ on: route.r.page === 'places' || route.r.page === 'place' }" :data-tip="t.top.placesTip" @click="go({ page: 'places' })">{{ t.top.places }}</a>
        <a :class="{ on: route.r.page === 'releases' }" :data-tip="t.top.releasesTip" @click="go({ page: 'releases', focus: '' })">{{ t.top.releases }}</a>
        <a :class="{ on: route.r.page === 'sources' }" :data-tip="t.top.sourcesTip" @click="go({ page: 'sources' })">{{ t.top.sources }}</a>
        <a :class="{ on: route.r.page === 'storage' }" :data-tip="t.top.storageTip" @click="go({ page: 'storage' })">{{ t.top.storage }}</a>
      </nav>
      <div class="sp"></div>
      <div class="stat" :data-tip="t.top.statTip">
        <i :class="{ up: store.gameUp }"></i>{{ t.top.builder(store.builderVersion) }} · {{ store.gameUp ? t.top.gameUp : t.top.gameDown }}
        · <i :class="{ up: store.builderUp }"></i>{{ store.builderUp ? t.top.builderUp : t.top.builderDown }}
      </div>
      <button class="lang" :data-tip="t.top.langTip" @click="setLang(i18n.realCurrentLang === 'es' ? 'en' : 'es')">
        {{ i18n.realCurrentLang === 'es' ? 'ES' : 'EN' }}
      </button>
    </header>
    <PlacesPage v-if="route.r.page === 'places'" />
    <PlacePage v-else-if="route.r.page === 'place'" :key="route.r.slug" :slug="route.r.slug" :step="route.r.step" />
    <ReleasesPage v-else-if="route.r.page === 'releases'" :focus="route.r.focus" />
    <SourcesPage v-else-if="route.r.page === 'sources'" />
    <StoragePage v-else-if="route.r.page === 'storage'" />
  </div>
</template>
