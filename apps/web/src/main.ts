import { createApp } from 'vue';
import { showUnreleased } from '@f-light/core/release';
import App from './App.vue';
import { installErrorReporting } from './platform/errors';
import { debug } from './platform/debug';

showUnreleased(import.meta.env.DEV); // dev builds show unreleased modes, aircraft and maps

// The controller manager (docs/CONTROLLER_DB.md): a dev-only page, `?dev=controllers` in dev
// builds or with `?debug=1`. Loaded on its own so players never download it.
const devPage = new URLSearchParams(location.search).get('dev');
if (devPage === 'controllers' && (import.meta.env.DEV || debug)) {
  void import('./dev/controllers/ControllerManager.vue').then(({ default: Manager }) => {
    const app = createApp(Manager);
    installErrorReporting(app);
    app.mount('#app');
  });
} else {
  const app = createApp(App);
  installErrorReporting(app);
  app.mount('#app');
}
