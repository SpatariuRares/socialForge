<script setup lang="ts">
import type { IdeaCard as Idea } from '../../shared/ideaLake'
import { ref } from 'vue'
import type { IdeaStage } from '../../shared/ideaStages'
import IdeaCard from './IdeaCard.vue'
import { IDEA_DRAG_TYPE } from './stageMove'

/** Ideas kept apart from the columns of the flow (On hold, Discarded), as a row of cards; a card dropped on it moves to its stage. */
const props = defineProps<{ id: string; label: string; ideas: Idea[]; stage: IdeaStage }>()
const emit = defineEmits<{ move: [path: string, stage: IdeaStage] }>()

const over = ref(false)

function drop(event: DragEvent) {
  over.value = false
  const path = event.dataTransfer?.getData(IDEA_DRAG_TYPE)
  if (path) emit('move', path, props.stage)
}
</script>

<template>
  <section class="idea-shelf" :class="{ 'drop-target': over }" :aria-labelledby="id" :data-stage="stage" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="drop">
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
.idea-shelf.drop-target {
  border-color: var(--brand);
  border-style: solid;
}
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
