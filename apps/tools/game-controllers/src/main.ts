import { createApp } from 'vue';
import { DRAWING_CSS } from '@f-light/core/controllers/drawing';
import { installRenderGuard } from '@web/dev/renderGuard';
import ControllerManager from './ControllerManager.vue';

// The controller drawings' styles, once for the page: the drawings come without them (style: false).
const style = document.createElement('style');
style.textContent = DRAWING_CSS;
document.head.append(style);

const app = createApp(ControllerManager);
if (import.meta.env.DEV) installRenderGuard(app);
app.mount('#app');
