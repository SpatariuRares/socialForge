<script setup lang="ts">
import { Tag } from 'lucide-vue-next'

defineProps<{ series?: string }>()
</script>

<template>
  <span v-if="series" class="series">
    <Tag :size="13" aria-hidden="true" />
    <span><span class="sr-only">Series · </span>{{ series }}</span>
  </span>
</template>

<style scoped>
.series {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 0.3rem;
  width: fit-content;
  max-width: 100%;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--brand-strong);
  overflow-wrap: anywhere;
}
.series svg { flex: none; }
</style>
