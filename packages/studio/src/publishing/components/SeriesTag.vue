<script setup lang="ts">
import { Tag } from 'lucide-vue-next'
import { computed, inject } from 'vue'
import type { CalendarPost, Candidate } from '../../../shared/calendar'
import { seriesContext } from '../calendar/editorialSeries'

const props = defineProps<{ item: CalendarPost | Candidate }>()
const editorial = inject(seriesContext, undefined)
const series = computed(() => editorial?.current(props.item) ?? props.item.series)
</script>

<template>
  <span v-if="series" class="series">
    <Tag :size="13" aria-hidden="true" />
    <span><span class="sr-only">Series · </span>{{ editorial?.label(series) ?? series }}</span>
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
