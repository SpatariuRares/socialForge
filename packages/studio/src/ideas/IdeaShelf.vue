<script setup lang="ts">
import type { IdeaCard as Idea } from '../../shared/ideaLake'
import IdeaCard from './IdeaCard.vue'

/** Ideas kept apart from the columns of the flow (On hold, Discarded), as a row of cards. */
defineProps<{ id: string; label: string; ideas: Idea[] }>()
</script>

<template>
  <section class="idea-shelf" :aria-labelledby="id">
    <h2 :id="id">
      {{ label }} <span class="count" :aria-label="`${ideas.length} ideas`">{{ ideas.length }}</span>
    </h2>
    <ul v-if="ideas.length">
      <li v-for="idea in ideas" :key="idea.path"><IdeaCard :idea="idea" /></li>
    </ul>
    <p v-else class="empty">No ideas</p>
  </section>
</template>

<style scoped>
.idea-shelf {
  margin-top: 1rem;
  padding: 0.75rem;
  border: 1px dashed var(--rule-strong);
  border-radius: var(--radius-md);
}
h2 {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0 0 0.65rem;
  font-size: 0.875rem;
  font-weight: 650;
}
.count {
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  background: var(--sheet-sunk);
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
ul {
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 0.5rem;
  margin: 0;
  padding: 0;
}
.empty {
  margin: 0;
  color: var(--ink-faint);
  font-size: 0.8125rem;
}
</style>
