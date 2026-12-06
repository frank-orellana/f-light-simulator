import { createApp } from 'vue';
import App from './App.vue';
import { installErrorReporting } from './platform/errors';

const app = createApp(App);
installErrorReporting(app);
app.mount('#app');
