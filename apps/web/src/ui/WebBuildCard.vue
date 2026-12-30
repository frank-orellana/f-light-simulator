<script setup lang="ts">
// Settings, General, in a web preview with developer features only (pnpm preview --dev): its build number, and whether
// main has a newer one, asked of the computer (platform/appUpdates.ts).
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { readVersion } from '@f-light/core/version';
import { t } from '../i18n';
import { newestBuild } from '../platform/appUpdates';
import { reportAsyncError } from '../platform/errors';

const { build = 0, dirty } = readVersion(__APP_VERSION__);
const newest = ref<number>();
const asking = ref(false);
async function check() {
  if (asking.value) return;
  asking.value = true;
  try {
    newest.value = await newestBuild();
  } catch {
    newest.value = undefined; // the computer does not answer: the card says so
  } finally {
    asking.value = false;
  }
}
const seen = () => { if (!document.hidden) check().catch(reportAsyncError); };
onMounted(() => { seen(); document.addEventListener('visibilitychange', seen); });
onBeforeUnmount(() => document.removeEventListener('visibilitychange', seen));
</script>

<template>
  <section>
    <h2>{{ t.webBuild.title }}</h2>
    <div class="line">
      <div>
        <b>{{ t.appUpdates.here(build) }}{{ dirty ? '*' : '' }}</b>
        <span class="detail" role="status">{{ newest ? newest > build ? t.webBuild.newer(newest) : t.appUpdates.newest
          : asking ? t.appUpdates.checking : t.webBuild.unreachable }}</span>
      </div>
      <button :disabled="asking" @click="check">{{ t.appUpdates.check }}</button>
    </div>
  </section>
</template>

<style scoped>
h2 { margin: 10px 0 2px; font: 700 19px 'Barlow Condensed', Barlow, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; color: #6fd0ff; }
button {
  flex: none; min-height: 40px; padding: 0 14px; font: inherit; font-weight: 600; color: inherit; cursor: pointer;
  border: 1px solid #2c3d4e; border-radius: 10px; background: #17222e;
}
.detail { display: block; margin: 0; font-size: 13px; line-height: 1.35; color: #a9bac9; }
.line { display: flex; align-items: center; justify-content: space-between; gap: 8px 14px; padding: 10px 0; }
</style>
