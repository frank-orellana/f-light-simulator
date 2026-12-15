import { createApp } from 'vue';
import { showUnreleased } from '@f-light/core/release';
import App from './App.vue';
import { installErrorReporting } from './platform/errors';

showUnreleased(import.meta.env.DEV); // dev builds show unreleased modes, aircraft and maps
// The benchmark on a device (dev and bench builds only): a page that runs the game in frames.
const bench = (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).get('bench');
if (bench && bench !== 'run' && bench !== 'manual') {
  void import('./dev/benchRunner').then(({ startRunner }) => startRunner());
} else {
  const app = createApp(App);
  installErrorReporting(app);
  app.mount('#app');
}
