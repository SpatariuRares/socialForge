<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { Candidate } from '../../shared/calendar'
import { candidateMeta } from '../calendar/labels'

defineProps<{ candidates: Candidate[] }>()
</script>

<template>
  <details v-if="candidates.length > 0" class="candidates">
    <summary><ChevronRight class="chevron" :size="12" :stroke-width="2.5" aria-hidden="true" />Candidates ({{ candidates.length }})</summary>
    <ul>
      <li v-for="candidate in candidates" :key="candidate.id" :title="candidate.hook ?? candidate.cf">
        <span class="name">{{ candidate.name }}</span>
        <span class="meta">{{ candidateMeta(candidate) }}</span>
      </li>
    </ul>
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
li {
  padding: 0.25rem 0.4rem;
  border: 1px dashed color-mix(in srgb, var(--color-accent) 45%, white);
  border-radius: var(--radius-sm);
  background: var(--color-card);
  line-height: 1.3;
}
.name {
  display: block;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.meta,
.no-candidates {
  display: block;
  color: var(--color-muted-foreground);
  font-size: 0.6875rem;
}
</style>
