<script setup lang="ts">
import { inject, ref } from 'vue'
import { RotateCcw, Tag } from 'lucide-vue-next'
import type { CalendarPost, Candidate } from '../../../shared/calendar'
import { seriesContext } from '../calendar/editorialSeries'
import SeriesTag from './SeriesTag.vue'

defineProps<{ item: CalendarPost | Candidate }>()
const editorial = inject(seriesContext, undefined)
const field = ref<HTMLSelectElement>()
</script>

<template>
  <div v-if="editorial && (editorial.available.value.length || editorial.current(item) || editorial.changed(item))" class="editor">
    <label>
      <span>
        <i v-if="editorial.color(item)" :style="{ backgroundColor: editorial.color(item) }" aria-hidden="true"></i>
        <Tag v-else :size="14" aria-hidden="true" />Series
      </span>
      <select
        ref="field" aria-label="Editorial series" :value="editorial.current(item)"
        @change="editorial.choose(item, ($event.target as HTMLSelectElement).value)"
      >
        <option value="">No series</option>
        <option v-if="editorial.archived(editorial.current(item))" :value="editorial.current(item)">
          {{ editorial.label(editorial.current(item)) }} (archived)
        </option>
        <option v-for="name in editorial.available.value" :key="name" :value="name">{{ editorial.label(name) }}</option>
      </select>
    </label>
    <button
      v-if="editorial.changed(item)" type="button" class="button icon-only"
      aria-label="Restore original series" title="Restore original series"
      @click="field?.focus(); editorial.choose(item)"
    >
      <RotateCcw :size="15" aria-hidden="true" />
    </button>
    <small v-if="!editorial.saved.value" role="status">Couldn’t save the series. Changes only apply to this view.</small>
    <small v-else-if="editorial.changed(item)" role="status">Saved in this browser for this profile.</small>
  </div>
  <SeriesTag v-else :item="item" />
</template>

<style scoped>
.editor, label, span { display: flex; align-items: center; gap: 0.5rem; }
.editor { flex-wrap: wrap; }
label { flex: 1; min-width: 0; font-size: 0.875rem; font-weight: 600; }
i { width: 0.875rem; height: 0.875rem; border-radius: 50%; }
select {
  flex: 1;
  min-width: 0;
  min-height: 2.4rem;
  background: var(--sheet);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  padding-inline: 0.5rem;
  cursor: pointer;
}
small { flex-basis: 100%; color: var(--ink-soft); font-size: 0.8125rem; }
</style>
