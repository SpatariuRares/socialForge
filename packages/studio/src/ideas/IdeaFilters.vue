<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { isFiltering, noFilter, type IdeaFilter } from './ideaFilter'

/** The filters above the board: a title search, section, proposed format and priority, combined. */
defineProps<{ sections: string[]; formats: string[] }>()
const filter = defineModel<IdeaFilter>({ required: true })
/** Whether the Discarded ideas are shown; apart from the filters, so clearing them keeps it. */
const discarded = defineModel<boolean>('discarded', { required: true })
</script>

<template>
  <form class="idea-filters" role="search" aria-label="Filter the ideas" @submit.prevent>
    <label class="search">
      <span>Search</span>
      <input v-model="filter.search" type="search" name="search" placeholder="An idea's title" autocomplete="off" />
    </label>
    <label>
      <span>Section</span>
      <select v-model="filter.section" name="section">
        <option value="">All sections</option>
        <option v-for="section in sections" :key="section" :value="section">{{ section }}</option>
      </select>
    </label>
    <label>
      <span>Proposed format</span>
      <select v-model="filter.format" name="format">
        <option value="">All formats</option>
        <option v-for="format in formats" :key="format" :value="format">{{ format }}</option>
      </select>
    </label>
    <label>
      <span>Priority</span>
      <select v-model="filter.priority" name="priority">
        <option value="">Any priority</option>
        <option value="subito">Subito</option>
        <option value="none">No priority</option>
      </select>
    </label>
    <label class="toggle">
      <input v-model="discarded" type="checkbox" name="discarded" />
      <span>Show discarded</span>
    </label>
    <button v-if="isFiltering(filter)" type="button" class="clear" @click="filter = noFilter()">
      <X :size="14" aria-hidden="true" />Clear filters
    </button>
  </form>
</template>

<style scoped>
.idea-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.6rem 0.9rem;
  margin: 0 0 1rem;
}
label {
  display: grid;
  gap: 0.2rem;
  font-size: 0.8125rem;
  font-weight: 550;
  color: var(--ink-soft);
}
select,
input {
  min-height: 2.25rem;
  padding: 0.3rem 0.55rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
}
.toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.25rem;
  color: var(--ink);
}
.toggle input {
  width: 1rem;
  height: 1rem;
  margin: 0;
  accent-color: var(--brand);
}
.toggle:has(:focus-visible) {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.search input {
  width: min(18rem, 100%);
}
.clear {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: 2.25rem;
  padding: 0.3rem 0.7rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
}
select:focus-visible,
input:focus-visible,
.clear:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>
