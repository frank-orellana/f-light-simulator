import { createApp } from 'vue';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App.vue';
import { installTooltips } from './tooltips.ts';

installTooltips();
createApp(App).mount('#app');
