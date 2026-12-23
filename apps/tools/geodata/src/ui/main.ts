import { createApp } from 'vue';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { installRenderGuard } from '../../../../web/src/dev/renderGuard.ts';
import App from './App.vue';
import { installTooltips } from './tooltips.ts';

installTooltips();
const app = createApp(App);
if (import.meta.env.DEV) installRenderGuard(app);
app.mount('#app');
