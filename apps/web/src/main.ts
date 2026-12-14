import { createApp } from 'vue';
import { showUnreleased } from '@f-light/core/release';
import App from './App.vue';
import { installErrorReporting } from './platform/errors';

showUnreleased(import.meta.env.DEV); // dev builds show unreleased modes, aircraft and maps
const app = createApp(App);
installErrorReporting(app);
app.mount('#app');
