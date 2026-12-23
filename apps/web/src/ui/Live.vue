<script setup lang="ts">
// A part of a page that shows values changing every frame (ui/live.ts; the controller manager's
// padValues.ts): its slot is rendered here, so what it reads re-renders only this part, not the
// page around it with its dropdowns. live: the render guard (dev/renderGuard.ts) lets it.
defineOptions({ live: true });
</script>

<template><slot /></template>
