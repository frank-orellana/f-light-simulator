import { createApp } from 'vue';
import { installRenderGuard } from '@web/dev/renderGuard';

// ?model=<id>: the model editor (docs/MODELS.md); otherwise the track builder.
const page = new URL(location.href).searchParams.has('model') ? import('./ModelEditor.vue') : import('./App.vue');
page.then(({ default: component }) => {
  const app = createApp(component);
  if (import.meta.env.DEV) installRenderGuard(app);
  app.mount('#app');
}).catch(console.error);
