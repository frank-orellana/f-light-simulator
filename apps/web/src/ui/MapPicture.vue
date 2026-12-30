<script setup lang="ts">
// A map's picture, 16:9: the one taken of it (pnpm map-previews), or its drawing where there is none, or none can be had.
import { onBeforeUnmount, shallowRef, watch } from 'vue';
import { keptPicture } from '../platform/placeFiles';
import { SKY, type MapArt } from './mapArt';

const props = defineProps<{ url?: string; art: MapArt }>();
const src = shallowRef<string>();
const free = () => { if (src.value?.startsWith('blob:')) URL.revokeObjectURL(src.value); };
watch(() => props.url, (url) => { free(); src.value = url; }, { immediate: true });
onBeforeUnmount(free);

/** No connection, perhaps: a map kept for offline has its picture with it. */
async function failed() {
  const { url } = props, first = src.value === url;
  free();
  src.value = undefined;
  const kept = first && url ? await keptPicture(url) : undefined;
  if (kept && props.url === url) src.value = URL.createObjectURL(kept);
}
</script>

<template>
  <img v-if="src" class="map-picture" :src="src" alt="" width="640" height="360" loading="lazy" decoding="async" :style="{ background: SKY }" @error="failed">
  <svg v-else class="map-picture" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="160" height="90" :fill="SKY" />
    <path :d="art.far" :fill="art.farColour" />
    <path :d="art.near" :fill="art.nearColour" />
    <path :d="art.feature" :fill="art.featureColour" />
  </svg>
</template>

<style scoped>
.map-picture { display: block; object-fit: cover; }
</style>
