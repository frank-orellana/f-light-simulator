import { reportAsyncError } from './platform/errors';
import { createApp } from 'vue';
import { showUnreleased } from '@f-light/core/release';
import { showFrameRateByDefault } from '@f-light/core/settings';
import App from './App.vue';
import { installErrorReporting } from './platform/errors';
import { installRenderGuard } from './dev/renderGuard';

showUnreleased(import.meta.env.DEV); // dev builds show unreleased modes, aircraft and maps
showFrameRateByDefault(import.meta.env.DEV); // dev builds start with the frame rate on; it can be turned off
// The benchmark on a device (dev and bench builds only): a page that runs the game in frames.
const bench = (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).get('bench');
if (bench && bench !== 'run' && bench !== 'manual') {
  import('./dev/benchRunner').then(({ startRunner }) => startRunner()).catch(reportAsyncError);
} else {
  const app = createApp(App);
  installErrorReporting(app);
  if (import.meta.env.DEV) installRenderGuard(app);
  app.mount('#app');
}
