<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { Candidate } from '../../../shared/calendar'
import CandidateBadge from './CandidateBadge.vue'
import { candidateMeta, sameThemeNote } from '../calendar/labels'

defineProps<{
  /** The shortlist of this day. */
  candidates: Candidate[]
  /** How many candidates there are in all; "Show all" opens them. */
  total?: number
}>()
defineEmits<{
  select: [candidate: Candidate, element: HTMLElement]
  showAll: [element: HTMLElement]
}>()
</script>

<template>
  <details v-if="candidates.length > 0" class="candidates">
    <summary><ChevronRight class="chevron" :size="12" :stroke-width="2.5" aria-hidden="true" />Candidates</summary>
    <ul>
      <li v-for="candidate in candidates" :key="candidate.id">
        <button type="button" :title="candidate.hook" @click="$emit('select', candidate, $event.currentTarget as HTMLElement)">
          <CandidateBadge :candidate="candidate" />
          <span class="name">{{ candidate.name }}</span>
          <span class="meta">{{ candidateMeta(candidate) }}</span>
          <span v-if="candidate.themes?.length" class="themes">{{ candidate.themes.join(', ') }}</span>
          <span v-for="conflict in candidate.sameTheme" :key="`${conflict.post} ${conflict.theme}`" class="same-theme">{{ sameThemeNote(conflict) }}</span>
        </button>
      </li>
    </ul>
    <button v-if="total" type="button" class="show-all" @click="$emit('showAll', $event.currentTarget as HTMLElement)">
      Show all ({{ total }})
    </button>
  </details>
  <span v-else class="no-candidates">No undated draft</span>
</template>

<style scoped>
.candidates {
  font-size: 0.75rem;
}
summary {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  padding: 0.1rem 0.3rem 0.1rem 0.15rem;
  border-radius: 4px;
  list-style: none;
  color: var(--color-accent-strong);
  font-weight: 600;
  transition: background-color var(--duration) var(--ease);
}
summary::-webkit-details-marker {
  display: none;
}
summary:hover {
  background: var(--color-accent-soft);
}
.chevron {
  transition: transform var(--duration) var(--ease);
}
details[open] .chevron {
  transform: rotate(90deg);
}
ul {
  list-style: none;
  margin: 0.3rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.25rem;
}
li button {
  display: block;
  width: 100%;
  padding: 0.25rem 0.4rem;
  border: 1px dashed color-mix(in srgb, var(--color-accent) 45%, white);
  border-radius: var(--radius-sm);
  background: var(--color-card);
  color: inherit;
  font: inherit;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
}
li button:hover {
  border-style: solid;
}
.name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.meta,
.no-candidates {
  display: block;
  color: var(--color-muted-foreground);
  font-size: 0.6875rem;
}
.themes {
  display: block;
  color: var(--color-primary-strong);
  font-size: 0.6875rem;
  overflow-wrap: anywhere;
}
.same-theme {
  display: block;
  color: var(--color-accent-strong);
  font-size: 0.6875rem;
  font-weight: 600;
}
.show-all {
  margin-top: 0.25rem;
  padding: 0.1rem 0.3rem;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--color-accent-strong);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.show-all:hover {
  background: var(--color-accent-soft);
}
</style>
