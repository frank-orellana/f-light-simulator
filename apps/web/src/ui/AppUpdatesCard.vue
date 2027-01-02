<script setup lang="ts">
// Settings, General, in the Android dev app only: the dev and test apps on this phone and the newest ones built on the
// computer, to install over Wi-Fi (platform/appUpdates.ts).
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { GAME_SHORT } from '@f-light/core/gameName';
import { t } from '../i18n';
import { APP_CHANNELS, builtApps, installApp, installedApps, onInstalled, openUpdatesPage, type AppUpdates, type Channel } from '../platform/appUpdates';
import { reportAsyncError } from '../platform/errors';

const here = ref<Partial<Record<Channel, number>>>({});
const built = ref<AppUpdates>();
const asking = ref(false);
async function check() {
  if (asking.value) return;
  asking.value = true;
  try {
    here.value = await installedApps();
    built.value = await builtApps();
  } catch {
    built.value = undefined;
  } finally {
    asking.value = false;
  }
}
// Back from Android's installer, or from the computer's page.
const seen = () => { if (!document.hidden) check().catch(reportAsyncError); };
const installed = onInstalled(seen);
installed.catch(reportAsyncError);
onMounted(() => { seen(); document.addEventListener('visibilitychange', seen); });
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', seen);
  installed.then((l) => l.remove()).catch(reportAsyncError);
});

const getting = ref<{ channel: Channel; part: number }>();
const failed = ref<Channel>();
async function install(channel: Channel) {
  failed.value = undefined;
  getting.value = { channel, part: 0 };
  try {
    await installApp(channel, (part) => { getting.value = { channel, part }; });
  } catch (error) {
    failed.value = channel;
    reportAsyncError(error);
  } finally {
    getting.value = undefined;
  }
}
const isNewer = (channel: Channel) => (built.value?.apps[channel]?.build ?? 0) > (here.value[channel] ?? 0);
function note(channel: Channel) {
  if (getting.value?.channel === channel) return t.appUpdates.getting(Math.floor(getting.value.part * 100));
  if (failed.value === channel) return t.appUpdates.failed;
  const mine = here.value[channel], app = built.value?.apps[channel];
  const news = !built.value ? '' : !app ? t.appUpdates.none : isNewer(channel) ? t.appUpdates.newer(app.build) : t.appUpdates.newest;
  return [mine ? t.appUpdates.here(mine) : t.appUpdates.notHere, news].filter(Boolean).join(' · ');
}
/** Newer code than both apps' newest builds have. */
const unbuilt = () => !!built.value?.main && APP_CHANNELS.some((c) => (built.value!.apps[c]?.build ?? 0) < built.value!.main!);
</script>

<template>
  <section>
    <h2>{{ t.appUpdates.title }}</h2>
    <p class="detail">{{ t.appUpdates.note }}</p>
    <div v-for="channel in APP_CHANNELS" :key="channel" class="line">
      <div><b>{{ GAME_SHORT }} {{ channel }}</b><span class="detail" role="status">{{ note(channel) }}</span></div>
      <button v-if="isNewer(channel)" class="go" :disabled="!!getting" @click="install(channel)">
        {{ here[channel] ? t.appUpdates.update : t.appUpdates.install }}
      </button>
    </div>
    <div class="line">
      <span class="detail" role="status">{{ asking && !built ? t.appUpdates.checking : !built ? t.appUpdates.unreachable
        : built.building ? t.appUpdates.building : built.main ? t.appUpdates.main(built.main) : '' }}</span>
      <button v-if="built && !built.building && unbuilt()" :title="t.appUpdates.makeTip" @click="openUpdatesPage">{{ t.appUpdates.make }}</button>
      <button v-else :disabled="asking" @click="check">{{ t.appUpdates.check }}</button>
    </div>
  </section>
</template>

<style scoped>
h2 { margin: 10px 0 2px; font: 700 19px 'Barlow Condensed', Barlow, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; color: #6fd0ff; }
button {
  min-height: 40px; padding: 0 14px; font: inherit; font-weight: 600; color: inherit; cursor: pointer;
  border: 1px solid #2c3d4e; border-radius: 10px; background: #17222e;
}
.detail { display: block; margin: 0; font-size: 13px; line-height: 1.35; color: #a9bac9; }
.line { display: flex; align-items: center; justify-content: space-between; gap: 8px 14px; padding: 10px 0; }
.line + .line { border-top: 1px solid #1d2b39; }
.line button { flex: none; min-height: 40px; padding: 0 14px; font-weight: 600; }
.line .go { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; }
</style>
