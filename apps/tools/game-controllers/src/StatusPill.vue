<script setup lang="ts">
// How sure a record is (guessed, looked up, tested, shipped), what that means, and where it comes from.
import type { FactStatus, Source } from '@f-light/core/controllers/db';
import { t } from './i18n';
import { sourceText } from './ui';

defineProps<{ status: FactStatus; sources?: Source[] }>();
const tr = t.controllerDb;
</script>

<template>
  <span :class="['pill', status]" :title="[tr.statusTips[status], sources?.length ? `${tr.sourcesTitle}\n${sourceText({ sources })}` : ''].filter(Boolean).join('\n\n')">{{ tr.status[status] }}</span>
</template>
