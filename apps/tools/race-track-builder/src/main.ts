import { createApp } from 'vue';

// ?model=<id>: the model editor (docs/MODELS.md); otherwise the track builder.
const page = new URL(location.href).searchParams.has('model') ? import('./ModelEditor.vue') : import('./App.vue');
page.then(({ default: component }) => createApp(component).mount('#app')).catch(console.error);
