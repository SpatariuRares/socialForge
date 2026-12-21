<script setup lang="ts">
import { Ban, Folder, Hourglass, Zap } from 'lucide-vue-next'
import type { IdeaCard } from '../../shared/ideaLake'
import { IDEA_DRAG_TYPE } from './stageMove'

/**
 * One idea on the board: its title, section, proposed format, priority and
 * hook; when to pick it up again when On hold, why it was discarded when
 * Discarded. Its title is a button that opens the idea's details: the Idea
 * Lake view listens for it (`button.idea-open`), so the board passes nothing on.
 * The card drags onto a column or shelf to change its stage.
 */
const props = defineProps<{ idea: IdeaCard }>()

function beginDrag(event: DragEvent) {
  if (!event.dataTransfer) return
  event.dataTransfer.setData(IDEA_DRAG_TYPE, props.idea.path)
  event.dataTransfer.effectAllowed = 'move'
}
</script>

<template>
  <article class="idea-card" :data-path="idea.path" draggable="true" @dragstart="beginDrag">
    <h3><button type="button" class="idea-open" :data-path="idea.path">{{ idea.title }}</button></h3>
    <p v-if="idea.hook" class="hook">{{ idea.hook }}</p>
    <p v-if="idea.stage === 'In attesa di novità' && idea.resumeIf" class="resume-if">
      <Hourglass :size="13" aria-hidden="true" /><span>Pick up again if: {{ idea.resumeIf }}</span>
    </p>
    <p v-if="idea.stage === 'Scartata' && idea.reason" class="discard-reason">
      <Ban :size="13" aria-hidden="true" /><span>Discarded because: {{ idea.reason }}</span>
    </p>
    <p class="meta">
      <span v-if="idea.section" class="section"><Folder :size="13" aria-hidden="true" />{{ idea.section }}</span>
      <span v-if="idea.format" class="format">{{ idea.format }}</span>
      <span v-if="idea.priority" class="priority"><Zap :size="13" aria-hidden="true" />Subito</span>
    </p>
  </article>
</template>

<style scoped>
.idea-card {
  position: relative;
  cursor: grab;
  padding: 0.65rem 0.75rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  box-shadow: var(--shadow-sm);
}
h3 {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 650;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.idea-open {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.idea-open::after {
  /* The whole card opens the details. */
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.idea-open:hover {
  color: var(--brand);
}
.idea-open:focus-visible {
  outline: none;
}
.idea-card:has(.idea-open:focus-visible) {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.hook {
  margin: 0.3rem 0 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
  line-height: 1.35;
}
.resume-if,
.discard-reason {
  display: flex;
  align-items: baseline;
  gap: 0.3rem;
  margin: 0.4rem 0 0;
  font-size: 0.8125rem;
  line-height: 1.35;
}
.resume-if svg,
.discard-reason svg {
  flex: none;
  align-self: center;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin: 0.5rem 0 0;
  font-size: 0.75rem;
}
.meta span {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.1rem 0.4rem;
  border-radius: 5px;
  background: var(--sheet-sunk);
  color: var(--ink-soft);
  font-weight: 550;
}
.meta .priority {
  background: var(--warn-soft);
  color: var(--warn);
}
</style>
