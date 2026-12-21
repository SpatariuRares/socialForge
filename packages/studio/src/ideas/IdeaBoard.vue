<script setup lang="ts">
import { computed } from 'vue'
import type { IdeaCard as Idea, IdeaLakeBoard } from '../../shared/ideaLake'
import type { IdeaStage } from '../../shared/ideaStages'
import IdeaCard from './IdeaCard.vue'

/** The stages of the flow, one column each; On hold and Discarded stay off the columns. */
const FLOW: readonly IdeaStage[] = ['Idea', 'Bozza', 'Copione', 'Da girare', 'Programmato', 'Pubblicato']

const props = defineProps<{ stages: IdeaLakeBoard['stages']; ideas: Idea[] }>()

const columns = computed(() =>
  FLOW.map((value) => ({
    value,
    label: props.stages.find((stage) => stage.value === value)?.label ?? value,
    ideas: props.ideas.filter((idea) => idea.stage === value),
  })),
)
</script>

<template>
  <div class="board" role="list" aria-label="Stages">
    <section
      v-for="column in columns"
      :key="column.value"
      class="idea-column"
      role="listitem"
      :aria-labelledby="`stage-${column.value}`"
      :data-stage="column.value"
    >
      <h2 :id="`stage-${column.value}`">
        {{ column.label }} <span class="count" :aria-label="`${column.ideas.length} ideas`">{{ column.ideas.length }}</span>
      </h2>
      <ul v-if="column.ideas.length">
        <li v-for="idea in column.ideas" :key="idea.path"><IdeaCard :idea="idea" /></li>
      </ul>
      <p v-else class="empty">No ideas</p>
    </section>
  </div>
</template>

<style scoped>
.board {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(15rem, 1fr);
  gap: 0.75rem;
  overflow-x: auto;
  padding-bottom: 0.5rem;
}
.idea-column {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0.75rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet-sunk);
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
  background: var(--sheet);
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
ul {
  list-style: none;
  display: grid;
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
