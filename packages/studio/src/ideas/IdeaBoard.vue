<script setup lang="ts">
import { computed, ref } from 'vue'
import type { IdeaCard as Idea, IdeaLakeBoard } from '../../shared/ideaLake'
import type { IdeaStage } from '../../shared/ideaStages'
import IdeaCard from './IdeaCard.vue'
import { IDEA_DRAG_TYPE } from './stageMove'

/** The stages of the flow, one column each; On hold and Discarded stay off the columns. */
const FLOW: readonly IdeaStage[] = ['Idea', 'Bozza', 'Copione', 'Da girare', 'Programmato', 'Pubblicato']

const props = defineProps<{ stages: IdeaLakeBoard['stages']; ideas: Idea[] }>()
/** A card dropped on a column: the idea's path and the column's stage. */
const emit = defineEmits<{ move: [path: string, stage: IdeaStage] }>()

const over = ref<IdeaStage>()

function drop(event: DragEvent, stage: IdeaStage) {
  over.value = undefined
  const path = event.dataTransfer?.getData(IDEA_DRAG_TYPE)
  if (path) emit('move', path, stage)
}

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
      :class="{ 'drop-target': over === column.value }"
      @dragover.prevent="over = column.value"
      @dragleave="over = undefined"
      @drop.prevent="drop($event, column.value)"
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
.idea-column.drop-target {
  border-color: var(--brand);
  outline: 2px dashed var(--brand);
  outline-offset: -2px;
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
