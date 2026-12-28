import { createApp } from 'vue';
import { installRenderGuard } from '@web/dev/renderGuard';
import { onModelList } from './modelsServer';

// ?model=<id>: the model editor (docs/MODELS.md); otherwise the track builder.
const isEditor = new URL(location.href).searchParams.has('model');
const page = isEditor ? import('./ModelEditor.vue') : import('./App.vue');
// The track builder places the models in core's list, read when it loads; the editor reads their files.
if (!isEditor) onModelList(() => location.reload());
page.then(({ default: component }) => {
  const app = createApp(component);
  if (import.meta.env.DEV) installRenderGuard(app);
  app.mount('#app');
}).catch(console.error);
