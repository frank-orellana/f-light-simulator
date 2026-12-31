<script setup lang="ts">
// A tiny tag at the top of the screen naming where the game runs and which build, such as
// web-dev, quest-browser-preview, web-test (the hosted test site) or web-snapshot (a preview with developer features), so a tester knows what they are looking at.
// Not on release builds. Under it the build number (* with changes not committed), the higher
// the newer, to compare the web with an app: a phone shows no tooltip. The dev server's is as of the page's load.
import { systemFromUserAgent } from '@f-light/core/controllers/system';
import { buildLabel } from '@f-light/core/version';
import { SNAPSHOT } from '../platform/devFeatures';

// The Capacitor apps' native bridge puts this on the page; a browser has none.
const native = (globalThis as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
const where = native === 'android' || native === 'ios'
  ? `${native}-app`
  : systemFromUserAgent(navigator.userAgent, false, navigator.maxTouchPoints).platform;
const mode = import.meta.env.MODE;
const stage = import.meta.env.DEV ? 'dev' : mode === 'production' ? '' : mode === 'android' ? import.meta.env.APP_BUILD : mode === 'offline' ? import.meta.env.APP_BUILD || mode : mode !== 'bench' && mode !== 'test' && SNAPSHOT ? 'snapshot' : mode;
const tag = stage && `${where}-${stage}`;
const version = __APP_VERSION__;
const build = mode === 'bench' ? '' : buildLabel(version);
</script>

<template>
  <div v-if="tag" class="build-tag" data-covers :title="version" aria-hidden="true">{{ tag }}<template v-if="build"><br>{{ build }}</template></div>
</template>

<style scoped>
.build-tag {
  position: fixed; top: max(1px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); z-index: 50;
  pointer-events: none; padding: 0 4px; border-radius: 3px; background: #0006; color: #fffb;
  font: 600 9px/1.4 system-ui, sans-serif; letter-spacing: 0.03em; white-space: nowrap; text-align: center;
}
</style>
